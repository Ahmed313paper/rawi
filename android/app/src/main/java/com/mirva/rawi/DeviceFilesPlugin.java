package com.mirva.rawi;

import android.content.ContentResolver;
import android.content.ContentUris;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import android.util.Base64;
import android.util.Log;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

/**
 * Scans accessible device storage via MediaStore for reading files ONLY.
 * Strictly excludes Office formats (.doc, .docx, .xls, .xlsx, .csv, .ppt, .pptx)
 * and system/cache/hidden folders.
 */
@CapacitorPlugin(name = "DeviceFiles")
public class DeviceFilesPlugin extends Plugin {
    private static final String TAG = "DeviceFilesPlugin";

    private static final Set<String> ALLOWED_EXTS = new HashSet<>(Arrays.asList(
        "pdf", "txt", "epub", "md", "rtf", "html"
    ));

    private static final Set<String> BLOCKED_EXTS = new HashSet<>(Arrays.asList(
        "doc", "docx", "xls", "xlsx", "csv", "ppt", "pptx"
    ));

    private String getExtension(String name) {
        if (name == null) return "";
        int dot = name.lastIndexOf('.');
        if (dot < 0 || dot == name.length() - 1) return "";
        return name.substring(dot + 1).toLowerCase(Locale.ROOT);
    }

    private boolean isExcludedPath(String pathOrRel) {
        if (pathOrRel == null) return false;
        String lower = pathOrRel.toLowerCase(Locale.ROOT);
        return lower.contains("/.android")
            || lower.contains("android/data")
            || lower.contains("android/obb")
            || lower.contains("/cache/")
            || lower.contains("/.")
            || lower.startsWith(".");
    }

    @PluginMethod
    public void scanBooks(PluginCall call) {
        JSArray results = new JSArray();
        try {
            ContentResolver cr = getContext().getContentResolver();
            Uri collection = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                ? MediaStore.Files.getContentUri(MediaStore.VOLUME_EXTERNAL)
                : MediaStore.Files.getContentUri("external");

            String[] projection = new String[] {
                MediaStore.Files.FileColumns._ID,
                MediaStore.Files.FileColumns.DISPLAY_NAME,
                MediaStore.Files.FileColumns.MIME_TYPE,
                MediaStore.Files.FileColumns.SIZE,
                MediaStore.Files.FileColumns.DATE_MODIFIED,
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                    ? MediaStore.Files.FileColumns.RELATIVE_PATH
                    : MediaStore.Files.FileColumns.DATA
            };

            try (Cursor cursor = cr.query(
                collection,
                projection,
                null,
                null,
                MediaStore.Files.FileColumns.DATE_MODIFIED + " DESC"
            )) {
                if (cursor != null) {
                    int idCol = cursor.getColumnIndexOrThrow(MediaStore.Files.FileColumns._ID);
                    int nameCol = cursor.getColumnIndexOrThrow(MediaStore.Files.FileColumns.DISPLAY_NAME);
                    int mimeCol = cursor.getColumnIndexOrThrow(MediaStore.Files.FileColumns.MIME_TYPE);
                    int sizeCol = cursor.getColumnIndexOrThrow(MediaStore.Files.FileColumns.SIZE);
                    int modCol = cursor.getColumnIndexOrThrow(MediaStore.Files.FileColumns.DATE_MODIFIED);
                    int pathCol = cursor.getColumnIndex(
                        Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                            ? MediaStore.Files.FileColumns.RELATIVE_PATH
                            : MediaStore.Files.FileColumns.DATA
                    );

                    int count = 0;
                    while (cursor.moveToNext() && count < 300) {
                        String name = cursor.getString(nameCol);
                        if (name == null || name.startsWith(".")) continue;

                        String ext = getExtension(name);
                        if (BLOCKED_EXTS.contains(ext) || !ALLOWED_EXTS.contains(ext)) {
                            continue;
                        }

                        String relPath = pathCol >= 0 ? cursor.getString(pathCol) : "";
                        if (isExcludedPath(relPath)) continue;

                        long size = cursor.getLong(sizeCol);
                        if (size <= 0) continue;

                        long id = cursor.getLong(idCol);
                        Uri fileUri = ContentUris.withAppendedId(collection, id);

                        JSObject item = new JSObject();
                        item.put("name", name);
                        item.put("uri", fileUri.toString());
                        item.put("mimeType", cursor.getString(mimeCol));
                        item.put("sizeBytes", size);
                        item.put("modifiedAt", cursor.getLong(modCol) * 1000L);
                        item.put("extension", ext);
                        results.put(item);
                        count++;
                    }
                }
            }
        } catch (Exception e) {
            Log.w(TAG, "Device file scan failed", e);
        }

        JSObject ret = new JSObject();
        ret.put("files", results);
        call.resolve(ret);
    }

    @PluginMethod
    public void readFileBase64(PluginCall call) {
        String uriStr = call.getString("uri", "");
        if (uriStr == null || uriStr.isEmpty()) {
            call.reject("Missing uri");
            return;
        }
        try {
            Uri uri = Uri.parse(uriStr);
            try (InputStream is = getContext().getContentResolver().openInputStream(uri)) {
                if (is == null) {
                    call.reject("Cannot open file stream");
                    return;
                }
                ByteArrayOutputStream buffer = new ByteArrayOutputStream();
                byte[] chunk = new byte[16384];
                int n;
                int total = 0;
                int maxBytes = 25 * 1024 * 1024; // 25 MB safety cap
                while ((n = is.read(chunk)) != -1) {
                    total += n;
                    if (total > maxBytes) {
                        call.reject("File too large to import inline (max 25MB).");
                        return;
                    }
                    buffer.write(chunk, 0, n);
                }
                String b64 = Base64.encodeToString(buffer.toByteArray(), Base64.NO_WRAP);
                JSObject ret = new JSObject();
                ret.put("data", b64);
                call.resolve(ret);
            }
        } catch (Exception e) {
            call.reject("Failed to read file: " + e.getMessage());
        }
    }
}
