'use client';
// Fork-only: connects the endpoint on a website's own app that reports its sign-ups.
import { useQueryClient } from '@tanstack/react-query';
import { Button, Column, Label, Row, Text, TextField } from '@umami/react-zen';
import { useState } from 'react';
import { useApi } from '@/components/hooks';
import { useSignupsConnectionQuery } from '@/components/hooks/queries/useSignupsQuery';

const HELP =
  "Show how many people sign up to this website's app, next to its traffic. Add the sign-ups " +
  'endpoint to the app (the umami-signups-endpoint skill does it for Laravel and Next.js), then ' +
  'enter its URL and token here. The token is stored encrypted.';

/** Connects a sign-ups endpoint to the website, or shows and removes the one connected. */
export function SignupsConnectForm({ websiteId }: { websiteId: string }) {
  const queryClient = useQueryClient();
  const { post, del } = useApi();
  const { data, isLoading } = useSignupsConnectionQuery(websiteId);
  const [url, setUrl] = useState('');
  const [token, setToken] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['signups:connection', { websiteId }] });
    queryClient.invalidateQueries({ queryKey: ['signups:stats'] });
    queryClient.invalidateQueries({ queryKey: ['signups:overview'] });
  };

  const run = async (action: () => Promise<unknown>) => {
    setError(null);
    setIsPending(true);

    try {
      await action();
      setUrl('');
      setToken('');
      refresh();
    } catch (e: any) {
      setError(e?.message || 'Something went wrong.');
    } finally {
      setIsPending(false);
    }
  };

  const handleConnect = () => run(() => post(`/websites/${websiteId}/signups`, { url, token }));
  const handleDisconnect = () => run(() => del(`/websites/${websiteId}/signups`));

  if (isLoading) {
    return null;
  }

  const connection = data?.connection;

  return (
    <Column gap="4">
      <Label>Sign-ups</Label>
      {connection ? (
        <>
          <Text>
            Reading sign-ups from <code>{connection.url}</code> with a token ending in{' '}
            <code>{connection.tokenHint}</code>.
          </Text>
          {error && <Text color="red">{error}</Text>}
          <Row>
            <Button variant="danger" onPress={handleDisconnect} isDisabled={isPending}>
              Disconnect
            </Button>
          </Row>
        </>
      ) : (
        <>
          <Text color="muted">{HELP}</Text>
          <TextField
            label="Endpoint URL"
            placeholder="https://example.com/api/umami/signups"
            value={url}
            onChange={setUrl}
            autoComplete="off"
          />
          <TextField
            label="Token"
            value={token}
            onChange={setToken}
            type="password"
            autoComplete="off"
          />
          {error && <Text color="red">{error}</Text>}
          <Row justifyContent="flex-end">
            <Button
              variant="primary"
              onPress={handleConnect}
              isDisabled={isPending || !url.trim() || !token.trim()}
            >
              Connect
            </Button>
          </Row>
        </>
      )}
    </Column>
  );
}
