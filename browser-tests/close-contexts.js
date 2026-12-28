// Fixture teardown reports cleanup failures separately from the test body.
export async function closeContexts(contexts) {
  const results = await Promise.allSettled(contexts.filter(Boolean).map(context => Promise.resolve().then(() => context.close())));
  const errors = results.filter(result => result.status === 'rejected').map(result => result.reason);
  if (errors.length) throw new AggregateError(errors, 'Browser context cleanup failed');
}
