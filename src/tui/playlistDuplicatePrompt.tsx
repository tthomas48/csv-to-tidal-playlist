import React from 'react';
import { Box, Text, render } from 'ink';
import SelectInput from 'ink-select-input';

export async function pickPlaylistIdInteractive(params: {
  playlistName: string;
  ids: string[];
}): Promise<string> {
  return new Promise((resolve, reject) => {
    const inkRef: { current: ReturnType<typeof render> | null } = { current: null };
    const items = params.ids.map((id) => ({ value: id, label: id }));
    const App = () => (
      <Box flexDirection="column" marginBottom={1}>
        <Text bold>Multiple playlists with the same title</Text>
        <Text dimColor>Title: {params.playlistName}</Text>
        <Text dimColor>Choose which playlist to update:</Text>
        <Box marginTop={1}>
          <SelectInput
            items={items}
            onSelect={(item) => {
              resolve(item.value);
              setImmediate(() => inkRef.current?.unmount());
            }}
          />
        </Box>
      </Box>
    );
    inkRef.current = render(<App />);
    inkRef.current.waitUntilExit().catch(reject);
  });
}

export type DuplicatePlaylistChoice = 'replace' | 'append' | 'skip';

export async function pickDuplicatePlaylistActionInteractive(params: {
  playlistName: string;
  playlistId: string;
}): Promise<DuplicatePlaylistChoice> {
  return new Promise((resolve, reject) => {
    const inkRef: { current: ReturnType<typeof render> | null } = { current: null };
    const items: Array<{ label: string; value: DuplicatePlaylistChoice }> = [
      {
        value: 'replace',
        label: 'Replace — remove current items, then add new tracks',
      },
      {
        value: 'append',
        label: 'Append — add new tracks after existing items',
      },
      { value: 'skip', label: 'Do nothing — skip playlist update' },
    ];
    const App = () => (
      <Box flexDirection="column" marginBottom={1}>
        <Text bold>Playlist already exists</Text>
        <Text dimColor>Title: {params.playlistName}</Text>
        <Text dimColor>Id: {params.playlistId}</Text>
        <Text dimColor>How should the new import be applied?</Text>
        <Box marginTop={1}>
          <SelectInput
            items={items}
            onSelect={(item) => {
              resolve(item.value as DuplicatePlaylistChoice);
              setImmediate(() => inkRef.current?.unmount());
            }}
          />
        </Box>
      </Box>
    );
    inkRef.current = render(<App />);
    inkRef.current.waitUntilExit().catch(reject);
  });
}
