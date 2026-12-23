const clerkIssuerUrl = process.env.CLERK_FRONTEND_API_URL

if (!clerkIssuerUrl) {
  throw new Error(
    'CLERK_ISSUER_URL is not set. Add it to your Convex dashboard environment variables ' +
      '(e.g. https://<your-clerk-instance>.clerk.accounts.dev). ' +
      'CLERK_FRONTEND_API_URL is also accepted as a fallback.',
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
