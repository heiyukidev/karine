const clerkIssuerUrl = process.env.CLERK_FRONTEND_API_URL

if (!clerkIssuerUrl) {
  throw new Error(
    'CLERK_FRONTEND_API_URL is not set. Add it to your Convex dashboard environment variables ' +
      '(e.g. https://<your-clerk-instance>.clerk.accounts.dev).',
  )
}

export default {
  providers: [
    {
      domain: clerkIssuerUrl,
      applicationID: 'convex',
    },
  ],
}
