package com.mirva.rawi;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.support.v4.media.MediaMetadataCompat;
import android.support.v4.media.session.MediaSessionCompat;
import android.support.v4.media.session.PlaybackStateCompat;

import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.media.app.NotificationCompat.MediaStyle;

public class RawiMediaService extends Service {
    public static final String CHANNEL_ID = "rawi_media_playback";
    public static final int NOTIFICATION_ID = 2101;

    public static final String ACTION_UPDATE = "com.mirva.rawi.MEDIA_UPDATE";
    public static final String ACTION_PLAY_PAUSE = "com.mirva.rawi.MEDIA_PLAY_PAUSE";
    public static final String ACTION_NEXT = "com.mirva.rawi.MEDIA_NEXT";
    public static final String ACTION_PREV = "com.mirva.rawi.MEDIA_PREV";
    public static final String ACTION_STOP = "com.mirva.rawi.MEDIA_STOP";

    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_SUBTITLE = "subtitle";
    public static final String EXTRA_IS_PLAYING = "isPlaying";

    public interface ActionCallback {
        void onAction(String action);
    }

    private static ActionCallback actionCallback;

    public static void setActionCallback(ActionCallback callback) {
        actionCallback = callback;
    }

    private MediaSessionCompat mediaSession;
    private AudioManager audioManager;
    private AudioFocusRequest focusRequest;
    private PowerManager.WakeLock wakeLock;
    private boolean noisyReceiverRegistered = false;

    private String currentTitle = "راوي";
    private String currentSubtitle = "";
    private boolean isPlaying = false;

    private final BroadcastReceiver noisyReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(intent.getAction())) {
                if (isPlaying && actionCallback != null) {
                    actionCallback.onAction("pause");
                }
            }
        }
    };

    private final AudioManager.OnAudioFocusChangeListener focusListener = focusChange -> {
        if (focusChange == AudioManager.AUDIOFOCUS_LOSS
            || focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
            if (isPlaying && actionCallback != null) {
                actionCallback.onAction("pause");
            }
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        createNotificationChannel();
        audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);

        PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
        if (pm != null) {
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "RAWI::MediaPlaybackWakeLock");
            wakeLock.setReferenceCounted(false);
        }

        mediaSession = new MediaSessionCompat(this, "RawiMediaSession");
        mediaSession.setCallback(new MediaSessionCompat.Callback() {
            @Override
            public void onPlay() {
                if (actionCallback != null) actionCallback.onAction("play");
            }

            @Override
            public void onPause() {
                if (actionCallback != null) actionCallback.onAction("pause");
            }

            @Override
            public void onSkipToNext() {
                if (actionCallback != null) actionCallback.onAction("next");
            }

            @Override
            public void onSkipToPrevious() {
                if (actionCallback != null) actionCallback.onAction("prev");
            }

            @Override
            public void onStop() {
                if (actionCallback != null) actionCallback.onAction("stop");
                stopSelfClean();
            }
        });
        mediaSession.setActive(true);

        if (!noisyReceiverRegistered) {
            registerReceiver(noisyReceiver, new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY));
            noisyReceiverRegistered = true;
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || intent.getAction() == null) {
            return START_NOT_STICKY;
        }
        String action = intent.getAction();
        switch (action) {
            case ACTION_UPDATE:
                String t = intent.getStringExtra(EXTRA_TITLE);
                String s = intent.getStringExtra(EXTRA_SUBTITLE);
                if (t != null && !t.isEmpty()) currentTitle = t;
                if (s != null) currentSubtitle = s;
                isPlaying = intent.getBooleanExtra(EXTRA_IS_PLAYING, false);
                handleAudioFocusAndWakeLock(isPlaying);
                updateMediaSession();
                startForeground(NOTIFICATION_ID, buildNotification());
                break;
            case ACTION_PLAY_PAUSE:
                if (actionCallback != null) actionCallback.onAction(isPlaying ? "pause" : "play");
                break;
            case ACTION_NEXT:
                if (actionCallback != null) actionCallback.onAction("next");
                break;
            case ACTION_PREV:
                if (actionCallback != null) actionCallback.onAction("prev");
                break;
            case ACTION_STOP:
                if (actionCallback != null) actionCallback.onAction("stop");
                stopSelfClean();
                break;
            default:
                break;
        }
        return START_NOT_STICKY;
    }

    private void handleAudioFocusAndWakeLock(boolean active) {
        if (active) {
            if (audioManager != null) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    AudioAttributes attrs = new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build();
                    focusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                        .setAudioAttributes(attrs)
                        .setOnAudioFocusChangeListener(focusListener)
                        .build();
                    audioManager.requestAudioFocus(focusRequest);
                } else {
                    audioManager.requestAudioFocus(
                        focusListener,
                        AudioManager.STREAM_MUSIC,
                        AudioManager.AUDIOFOCUS_GAIN
                    );
                }
            }
            if (wakeLock != null && !wakeLock.isHeld()) {
                wakeLock.acquire(60 * 60 * 1000L);
            }
        } else {
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
            }
        }
    }

    private void updateMediaSession() {
        long actions = PlaybackStateCompat.ACTION_PLAY
            | PlaybackStateCompat.ACTION_PAUSE
            | PlaybackStateCompat.ACTION_PLAY_PAUSE
            | PlaybackStateCompat.ACTION_SKIP_TO_NEXT
            | PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS
            | PlaybackStateCompat.ACTION_STOP;

        PlaybackStateCompat state = new PlaybackStateCompat.Builder()
            .setActions(actions)
            .setState(
                isPlaying ? PlaybackStateCompat.STATE_PLAYING : PlaybackStateCompat.STATE_PAUSED,
                PlaybackStateCompat.PLAYBACK_POSITION_UNKNOWN,
                1.0f
            )
            .build();
        mediaSession.setPlaybackState(state);

        MediaMetadataCompat metadata = new MediaMetadataCompat.Builder()
            .putString(MediaMetadataCompat.METADATA_KEY_TITLE, currentTitle)
            .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, currentSubtitle.isEmpty() ? "راوي · MIRVA" : currentSubtitle)
            .build();
        mediaSession.setMetadata(metadata);
    }

    private PendingIntent actionPendingIntent(String action, int reqCode) {
        Intent i = new Intent(this, RawiMediaService.class);
        i.setAction(action);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        return PendingIntent.getService(this, reqCode, i, flags);
    }

    private Notification buildNotification() {
        Intent launch = new Intent(this, MainActivity.class);
        launch.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        int launchFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            launchFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent contentIntent = PendingIntent.getActivity(this, 0, launch, launchFlags);

        return new NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle(currentTitle)
            .setContentText(currentSubtitle.isEmpty() ? "راوي · قراءة واستماع" : currentSubtitle)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentIntent(contentIntent)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(isPlaying)
            .setOnlyAlertOnce(true)
            .addAction(
                android.R.drawable.ic_media_previous,
                "السابق",
                actionPendingIntent(ACTION_PREV, 1)
            )
            .addAction(
                isPlaying ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play,
                isPlaying ? "إيقاف مؤقت" : "تشغيل",
                actionPendingIntent(ACTION_PLAY_PAUSE, 2)
            )
            .addAction(
                android.R.drawable.ic_media_next,
                "التالي",
                actionPendingIntent(ACTION_NEXT, 3)
            )
            .addAction(
                android.R.drawable.ic_menu_close_clear_cancel,
                "إغلاق",
                actionPendingIntent(ACTION_STOP, 4)
            )
            .setStyle(new MediaStyle()
                .setMediaSession(mediaSession.getSessionToken())
                .setShowActionsInCompactView(0, 1, 2))
            .build();
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "تشغيل الصوت في راوي",
                NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("التحكّم بالاستماع من الإشعارات وشاشة القفل");
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null) {
                nm.createNotificationChannel(channel);
            }
        }
    }

    private void stopSelfClean() {
        handleAudioFocusAndWakeLock(false);
        stopForeground(true);
        stopSelf();
    }

    @Override
    public void onDestroy() {
        handleAudioFocusAndWakeLock(false);
        if (audioManager != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && focusRequest != null) {
            audioManager.abandonAudioFocusRequest(focusRequest);
        }
        if (noisyReceiverRegistered) {
            try {
                unregisterReceiver(noisyReceiver);
            } catch (Exception ignored) {
                // ignore
            }
            noisyReceiverRegistered = false;
        }
        if (mediaSession != null) {
            mediaSession.setActive(false);
            mediaSession.release();
        }
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
