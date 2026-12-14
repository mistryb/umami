'use client';
import { useQueryClient } from '@tanstack/react-query';
import { Button, Column, Label, Row, Text, TextField } from '@umami/react-zen';
import { useState } from 'react';
import { useApi } from '@/components/hooks';
import { useStripeConnectionQuery } from '@/components/hooks/queries/useStripeQuery';

const KEY_HELP =
  'Use a restricted key with read access to Balance, Charges, Customers and Subscriptions. ' +
  'Create one in the Stripe dashboard under Developers → API keys. The key is stored encrypted.';

/** Connects a Stripe account to the website, or shows and removes the one connected. */
export function StripeConnectForm({ websiteId }: { websiteId: string }) {
  const queryClient = useQueryClient();
  const { post, del } = useApi();
  const { data, isLoading } = useStripeConnectionQuery(websiteId);
  const [apiKey, setApiKey] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['stripe:connection', { websiteId }] });
    queryClient.invalidateQueries({ queryKey: ['stripe:stats'] });
  };

  const run = async (action: () => Promise<unknown>) => {
    setError(null);
    setIsPending(true);

    try {
      await action();
      setApiKey('');
      refresh();
    } catch (e: any) {
      setError(e?.message || 'Something went wrong.');
    } finally {
      setIsPending(false);
    }
  };

  const handleConnect = () => run(() => post(`/websites/${websiteId}/stripe`, { apiKey }));
  const handleDisconnect = () => run(() => del(`/websites/${websiteId}/stripe`));

  if (isLoading) {
    return null;
  }

  const connection = data?.connection;

  return (
    <Column gap="4">
      <Label>Stripe</Label>
      {connection ? (
        <>
          <Text>
            Connected to{' '}
            <strong>{connection.accountName || connection.accountId || 'a Stripe account'}</strong>{' '}
            with key <code>{connection.keyHint}</code>
            {connection.livemode ? '' : ' (test mode)'}.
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
          <Text color="muted">
            Show this website's Stripe revenue next to its analytics. {KEY_HELP}
          </Text>
          <TextField
            label="Stripe API key"
            placeholder="rk_live_…"
            value={apiKey}
            onChange={setApiKey}
            type="password"
            autoComplete="off"
          />
          {error && <Text color="red">{error}</Text>}
          <Row justifyContent="flex-end">
            <Button
              variant="primary"
              onPress={handleConnect}
              isDisabled={isPending || !apiKey.trim()}
            >
              Connect
            </Button>
          </Row>
        </>
      )}
    </Column>
  );
}
