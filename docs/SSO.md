# Single sign-on: recommended architecture

Status: **investigated, not implemented.** TALYX uses its own password sign-in. Nothing in
this document requires a paid identity provider.

## Recommendation: OpenID Connect against the customer's existing identity provider

Enterprise customers almost always run an identity provider already (Microsoft Entra ID,
Google Workspace, Okta, Ping, or a self-hosted Keycloak). All of them speak **OpenID
Connect (OIDC)**, so TALYX should be an OIDC *relying party* rather than bundling or
reselling an identity service.

```
Browser ──► /api/auth/sso/start?org=<slug>
              │  builds authorization URL (PKCE + state + nonce, stored in a short-lived httpOnly cookie)
              ▼
        Customer IdP (Entra ID / Google / Okta / Keycloak)
              │  user authenticates (MFA and conditional access stay with the customer)
              ▼
         /api/auth/sso/callback
              │  exchange code → verify ID token (issuer, audience, signature via JWKS, nonce, expiry)
              │  map email / subject → existing TALYX user + membership in that organization
              ▼
        openSession() — same session cookie, RBAC, audit and lockout model as today
```

### Why OIDC rather than SAML first

- One standard covers every target IdP; SAML can be added later for the few that require it.
- Small dependency surface: `openid-client` (MIT, maintained) or ~200 lines over `jose`.
- No third-party broker sees TALYX tokens.

### Data model additions (when implemented)

| Table | Purpose |
|---|---|
| `identity_providers` | Per organization: issuer URL, client id, client secret **reference** (secret stored in the platform's secret manager, not in the database), allowed email domains, `enforced` flag |
| `user_identities` | Link of `users.id` to `(provider_id, subject)` so email changes at the IdP do not break the account |

### Rules

1. **No automatic provisioning by default.** An SSO login maps only to users that an
   administrator has invited or created; unmapped identities are refused and audited.
   Just-in-time provisioning can be an opt-in per organization, always with the
   `employee` role.
2. **Roles stay in TALYX.** IdP group claims may *suggest* a role, but role assignment
   remains an audited admin action, because talent and succession data are sensitive.
3. **Enforced SSO** disables password sign-in for that organization (except a break-glass
   admin account).
4. Deactivating a user in TALYX still ends their sessions immediately. SCIM deprovisioning
   from the IdP is a later step.

### Decisions needed before building

- Which IdPs the first customers use (to test against them).
- Where client secrets live in the deployment (environment variable vs secret manager).
- Whether just-in-time provisioning is wanted at all.
