# Security

- The local connector uses stdio. API calls go to `https://apimaster.ai/v1`. Its URL is fixed and HTTP redirects are rejected.
- Use a dedicated key with model and quota restrictions. Configure the key through a client secret store or local environment. Revoke a suspected exposed key in the [key console](https://apimaster.ai/console/keys). Revoke hosted OAuth access through the [MCP setup page](https://apimaster.ai/mcp/setup).
- Billable local generation tools are unavailable until the operator explicitly enables them. Keep MCP client approvals active for generation. A model-supplied confirmation field alone is not a trusted approval.
- On timeout or an unreadable response, keep the same request key and check the original submission before creating a replacement. Video recovery by key depends on the model. Check the original task or account usage when you cannot recover a video task ID.
- API results are external data. The connector displays selected fields, returns HTTPS media URLs as text, and does not download the media or run commands from responses. Keep signed result URLs private.
## Verification and reporting

- The hosted endpoint uses browser OAuth with S256 PKCE. Use the connected clients page to revoke an authorization.
- GitHub Checks run the protocol and billing-guard tests, a production dependency audit, a Git history credential scan and package and container checks. Install release packages only after verifying the published SHA-256 checksum. The lockfile shipped with the npm package fixes transitive dependency versions.
- Report a suspected vulnerability privately through [APIMaster support](https://apimaster.ai/contact). Include the connector version and steps that demonstrate the problem. Omit credentials, account IDs and signed URLs.
