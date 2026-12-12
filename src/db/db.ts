import * as SQLite from 'expo-sqlite';

export interface Transcription {
  id: number;
  url: string;
  text: string;
  timestamp: number;
  model_used: string;
  words_json?: string | null;
}

const DB_NAME = 'transcriptions.db';
const HISTORY_LIMIT = 500;
let db: SQLite.SQLiteDatabase | null = null;

export function getDb(): SQLite.SQLiteDatabase {
  if (!db) {
    db = SQLite.openDatabaseSync(DB_NAME);
  }
  return db;
}

export async function initDb(): Promise<void> {
  const database = getDb();
  await database.execAsync(`
    PRAGMA journal_mode = WAL;

    CREATE TABLE IF NOT EXISTS transcriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      url TEXT,
      text TEXT,
      timestamp INTEGER,
      model_used TEXT,
      words_json TEXT
    );

    CREATE TRIGGER IF NOT EXISTS cap_history AFTER INSERT ON transcriptions
    BEGIN
      DELETE FROM transcriptions WHERE id NOT IN (
        SELECT id FROM transcriptions ORDER BY timestamp DESC LIMIT ${HISTORY_LIMIT}
      );
    END;
  `);

  // Safe schema migration for existing v2.0.0 installs lacking words_json
  const cols = await database.getAllAsync<{ name: string }>('PRAGMA table_info(transcriptions)');
  if (!cols.some((c) => c.name === 'words_json')) {
    await database.execAsync('ALTER TABLE transcriptions ADD COLUMN words_json TEXT');
  }
}

export async function addTranscription(
  url: string,
  text: string,
  modelUsed: string,
  wordsJson?: string | null
): Promise<number> {
  const database = getDb();
  const timestamp = Date.now();
  const result = await database.runAsync(
    'INSERT INTO transcriptions (url, text, timestamp, model_used, words_json) VALUES (?, ?, ?, ?, ?)',
    [url, text, timestamp, modelUsed, wordsJson ?? null]
  );
  return result.lastInsertRowId;
}

export async function getTranscriptions(): Promise<Transcription[]> {
  const database = getDb();
  const rows = await database.getAllAsync<Transcription>(
    'SELECT * FROM transcriptions ORDER BY timestamp DESC'
  );
  return rows;
}

export async function clearHistory(): Promise<void> {
  const database = getDb();
  await database.runAsync('DELETE FROM transcriptions');
}
