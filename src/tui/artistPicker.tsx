import React from 'react';
import { Box, Text, render } from 'ink';
import SelectInput from 'ink-select-input';

export type PickerRow = { label: string; value: string };

export async function pickArtistInteractive(params: {
  query: string;
  items: PickerRow[];
  /** Highlighted row when the list opens (clamped to `items` length). */
  initialIndex?: number;
}): Promise<string> {
  return new Promise((resolve, reject) => {
    const inkRef: { current: ReturnType<typeof render> | null } = { current: null };
    const n = params.items.length;
    const raw = params.initialIndex ?? 0;
    const initialIndex = n === 0 ? 0 : Math.max(0, Math.min(raw, n - 1));
    const App = () => (
      <Box flexDirection="column" marginBottom={1}>
        <Text bold>Select artist for CSV row</Text>
        <Text dimColor>Query: {params.query}</Text>
        <Box marginTop={1}>
          <SelectInput
            initialIndex={initialIndex}
            items={params.items}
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
