# Property Leads API

## Endpoint
POST /api/property-leads

JSON body: property_id (UUID), sender_name, sender_email (optional), sender_phone (optional), message, website (honeypot; leave empty).

At least one contact field (email or phone) is required. Only published properties accept enquiries. The endpoint writes to property_leads with a server-only Supabase service-role client.

## Required server environment
- SUPABASE_URL (or NEXT_PUBLIC_SUPABASE_URL)
- SUPABASE_SERVICE_ROLE_KEY (Preview only until approved)
- APP_ORIGIN (exact preview origin; configure before accepting browser requests)

Optional distributed rate limiting:
- UPSTASH_REDIS_REST_URL
- UPSTASH_REDIS_REST_TOKEN

Without Upstash, rate limiting is process-local and is not sufficient for production or multi-instance deployment. Configure Upstash before enabling the public form.

## Important schema alignment
The handler expects property_leads columns: property_id, owner_id, sender_name, sender_email, sender_phone, message, status. Before applying any migration, compare these names and status values with the existing migration. Do not deploy or apply the migration until schema alignment and security review are complete.

The service-role key is never sent to the browser. Do not prefix it with NEXT_PUBLIC_.