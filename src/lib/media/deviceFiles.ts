import { Capacitor, registerPlugin } from '@capacitor/core';

export interface ScannedDeviceFile {
  name: string;
  uri: string;
  mimeType: string;
  sizeBytes: number;
  modifiedAt: number;
  extension: string;
}

interface DeviceFilesPluginInterface {
  scanBooks(): Promise<{ files: ScannedDeviceFile[] }>;
  readFileBase64(options: { uri: string }): Promise<{ data: string }>;
}

const DeviceFiles = registerPlugin<DeviceFilesPluginInterface>('DeviceFiles');

const BLOCKED_EXTS = new Set(['doc', 'docx', 'xls', 'xlsx', 'csv', 'ppt', 'pptx']);
const ALLOWED_EXTS = new Set(['pdf', 'txt', 'epub', 'md', 'rtf', 'html']);

export function isAllowedReadingFile(name: string): boolean {
  const dot = name.lastIndexOf('.');
  if (dot < 0) return false;
  const ext = name.slice(dot + 1).toLowerCase();
  return !BLOCKED_EXTS.has(ext) && ALLOWED_EXTS.has(ext);
}

export async function scanDeviceReadingFiles(): Promise<ScannedDeviceFile[]> {
  if (!Capacitor.isNativePlatform()) {
    return [];
  }
  try {
    const res = await DeviceFiles.scanBooks();
    return (res?.files || []).filter((f) => isAllowedReadingFile(f.name));
  } catch {
    return [];
  }
}

export async function readDeviceFileAsFileObject(
  item: ScannedDeviceFile,
): Promise<File> {
  const res = await DeviceFiles.readFileBase64({ uri: item.uri });
  const binary = atob(res.data);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new File([bytes], item.name, {
    type: item.mimeType || 'application/octet-stream',
    lastModified: item.modifiedAt || Date.now(),
  });
}
