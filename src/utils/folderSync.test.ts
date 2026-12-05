import test from 'node:test';
import assert from 'node:assert/strict';
import type { DirectoryHandleLike, FileSystemHandleLike } from '../db/db.ts';
import {
  collectAudioFilesFromDirectory,
  ensureFolderReadPermission,
} from './folderSync.ts';

function mockFileEntry(name: string, type = 'audio/mp4'): FileSystemHandleLike {
  return {
    name,
    kind: 'file',
    async getFile() {
      return new File(['audio'], name, { type, lastModified: 1000 });
    },
  };
}

function mockDirEntry(
  name: string,
  children: FileSystemHandleLike[],
  permissions?: {
    query?: 'granted' | 'denied' | 'prompt';
    request?: 'granted' | 'denied' | 'prompt';
  },
): DirectoryHandleLike {
  return {
    name,
    kind: 'directory',
    async *values() {
      for (const child of children) {
        yield child;
      }
    },
    queryPermission: permissions?.query
      ? async () => permissions.query!
      : undefined,
    requestPermission: permissions?.request
      ? async () => permissions.request!
      : undefined,
  };
}

test('collectAudioFilesFromDirectory traverses subfolders, ignores hidden files and non-audio', async () => {
  const hiddenDir = mockDirEntry('.Trash', [mockFileEntry('deleted.m4a')]);
  const subDir = mockDirEntry('Arijit', [
    mockFileEntry('song1.m4a'),
    mockFileEntry('notes.txt', 'text/plain'),
  ]);
  const root = mockDirEntry('Music', [
    mockFileEntry('.DS_Store', 'application/octet-stream'),
    mockFileEntry('song2.mp3', 'audio/mpeg'),
    mockFileEntry('cover.jpg', 'image/jpeg'),
    subDir,
    hiddenDir,
  ]);

  const files = await collectAudioFilesFromDirectory(root);
  assert.deepEqual(
    files.map((f) => f.name).sort(),
    ['song1.m4a', 'song2.mp3'],
  );
});

test('ensureFolderReadPermission requests permission only when not yet granted', async () => {
  const alreadyGranted = mockDirEntry('Music', [], { query: 'granted', request: 'denied' });
  assert.equal(await ensureFolderReadPermission(alreadyGranted), true);

  const promptThenAllow = mockDirEntry('Music', [], { query: 'prompt', request: 'granted' });
  assert.equal(await ensureFolderReadPermission(promptThenAllow), true);

  const promptThenDeny = mockDirEntry('Music', [], { query: 'prompt', request: 'denied' });
  assert.equal(await ensureFolderReadPermission(promptThenDeny), false);
});
