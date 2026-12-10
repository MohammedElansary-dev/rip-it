import * as FileSystem from 'expo-file-system/legacy';

const LOG_FILE = `${FileSystem.documentDirectory}logs.txt`;

/**
 * Writes a log message to the shared logs.txt file.
 * Capped at 300 lines to prevent infinite growth.
 */
export async function writeLog(message: string, level: 'INFO' | 'WARN' | 'ERROR' = 'INFO') {
  try {
    const timestamp = new Date().toISOString().replace('T', ' ').substring(0, 19);
    const logLine = `[${timestamp}] [${level}] ${message}\n`;

    const fileInfo = await FileSystem.getInfoAsync(LOG_FILE);
    if (fileInfo.exists) {
      const currentContent = await FileSystem.readAsStringAsync(LOG_FILE);
      const lines = currentContent.split('\n').filter(Boolean);
      lines.push(logLine.trim());
      
      // Keep last 300 lines
      if (lines.length > 300) {
        const trimmed = lines.slice(lines.length - 300);
        await FileSystem.writeAsStringAsync(LOG_FILE, trimmed.join('\n') + '\n');
      } else {
        await FileSystem.writeAsStringAsync(LOG_FILE, lines.join('\n') + '\n');
      }
    } else {
      await FileSystem.writeAsStringAsync(LOG_FILE, logLine);
    }
    console.log(logLine.trim());
  } catch (err) {
    console.error('Failed to write log:', err);
  }
}

/**
 * Reads all logs from the shared logs.txt file.
 */
export async function readLogs(): Promise<string> {
  try {
    const fileInfo = await FileSystem.getInfoAsync(LOG_FILE);
    if (fileInfo.exists) {
      return await FileSystem.readAsStringAsync(LOG_FILE);
    }
    return 'No logs found.';
  } catch (err: any) {
    return `Failed to read logs: ${err.message || String(err)}`;
  }
}

/**
 * Clears the shared logs.txt file.
 */
export async function clearLogs(): Promise<void> {
  try {
    await FileSystem.writeAsStringAsync(LOG_FILE, '');
    await writeLog('Logs cleared by user.');
  } catch (err) {
    console.error('Failed to clear logs:', err);
  }
}
