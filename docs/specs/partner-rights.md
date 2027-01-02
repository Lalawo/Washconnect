# Business models and partner rights (Phase 03)

## Business models

| Code | Name | Partner type | Contract needed |
| --- | --- | --- | --- |
| BM01 | Self-invested chain | COMPANY_OWNED | no |
| BM02 | Partner | MANAGED_OPERATOR | yes |
| BM03 | Franchise | FRANCHISE | yes |

- `business_models.partner_type_code` maps one to one to the existing partner type, so a partner stores no second field.
- An organization has at most one business model. Once set, its partners must have the matching type (`BUSINESS_MODEL_CONFLICT`).
- Contracts stay in `franchise_contracts`; type `partnership` covers BM02. Province, district and ward rights stay in `franchise_territories`.

## Service authorization

- `partner_service_authorizations` lets a partner offer a catalog service at every station or at one station, with dates.
- Switching on a service needs a current right (`PARTNER_SERVICE_NOT_AUTHORIZED`), switching on a wash model needs the partner's model permission (`PARTNER_MODEL_NOT_AUTHORIZED`). This covers the station configuration page and site templates, for partners and for the platform administrator alike. Amenities and stations without a partner are not restricted.
- What a station already runs stays on. Migration 0033 grants the rights that match today's use; anything else is listed by `GET /v1/tenancy/partner-rights-review`, which changes nothing.
- A right cannot be revoked while a station still sells the service on it (`PARTNER_RIGHT_IN_USE`).
- Importing stations from a list approves the wash models in that list for the partner, because only the platform administrator can import.

## Who can do what

The platform administrator edits business models and rights. Partners read their own rights and review list.
