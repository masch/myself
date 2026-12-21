# Offeror Onboarding — ER Model and Questionnaire

This document defines the minimum data collected to onboard an offeror onto the
exchange platform, the entity-relationship (ER) model behind it, and the matching
Google Forms questionnaire.

The model is intentionally independent of the current POC schema. The POC is used
only as a reference for domain concepts (offeror, offering, package, measure,
production type, geolocation); the entities below are designed for real operation.

## Scope and non-goals

- **In scope:** identity, contact, location, offer (product, service, or material),
  the exact exchange unit worth 1 CHAMPA, and the required consents.
- **Out of scope (at this stage):** delivery/pickup modality, shipping zones,
  delivery schedules, stock tracking, and offering expiration dates. The platform
  only makes the match and exchanges contacts; the people involved arrange the
  hand-over between themselves.
- **Fixed rule:** 1 CHAMPA = 150,000 ARS (current value, stored in `EXCHANGE_SETTINGS`).
  Every exchange unit is worth exactly 1 CHAMPA at onboarding. The offeror specifies
  the exact quantity or unit they exchange for 1 CHAMPA; if the ARS value of 1 CHAMPA
  changes in the future, the offeror adjusts the quantity they exchange manually.
- **Coordination channel:** the platform shares the offeror's WhatsApp number with
  the matched person, after the offeror's explicit consent.
- **Who fills the form:** the owner / contact person of the venture or person
  offering.

## Glossary

| Entity                  | Meaning                                                         |
| ----------------------- | --------------------------------------------------------------- |
| `OFFEROR`               | A person or venture that offers things in the exchange          |
| `CONTACT_PERSON`        | The owner/person who fills the form and answers for the offeror |
| `LOCATION`              | Where the offeror is located on the map                         |
| `OFFERING`              | A product, service, or material offered                         |
| `EXCHANGE_UNIT`         | Exact quantity/unit handed over for 1 CHAMPA                    |
| `CONSENT`               | Versioned acceptance of rules and data authorization            |
| `ONBOARDING_SUBMISSION` | One raw form submission before it becomes entities              |

## Catalog tables

Catalogs are loaded once and referenced by foreign keys. They are not typed freely
by the offeror.

### `CATEGORY`

Shared by `OFFEROR` and `OFFERING`.

| Value                        |
| ---------------------------- |
| Food                         |
| Natural cosmetics            |
| Textile                      |
| Handicrafts                  |
| Materials and supplies       |
| Professional services        |
| Trades and personal services |
| Other                        |

### `PROVINCE`

Fixed catalog of Argentine jurisdictions (24 values).

### `LOCALITY`

Normalized catalog of localities, each with `province_id` (FK `PROVINCE`).

### `PRODUCTION_TYPE` (products only)

| Value          |
| -------------- |
| Organic        |
| Agroecological |
| Biodynamic     |
| Vegan          |
| Conventional   |

### `MEASURE`

| Value |
| ----- |
| kg    |
| liter |
| unit  |
| meter |
| other |

### `SERVICE_UNIT`

| Value        |
| ------------ |
| hour         |
| session      |
| workday      |
| full service |

### `SERVICE_MODALITY`

| Value     |
| --------- |
| in person |
| remote    |
| both      |

### `MATERIAL_CONDITION`

| Value       |
| ----------- |
| new         |
| used        |
| refurbished |

## Entities

### `OFFEROR`

Only attributes common to any kind of offeror live here. Type-specific attributes
belong to `OFFERING`.

| Attribute     | Type                                    | Required | Source    |
| ------------- | --------------------------------------- | -------- | --------- |
| `id`          | UUID                                    | yes      | generated |
| `type`        | enum `venture` / `person`               | yes      | question  |
| `trade_name`  | text                                    | yes      | question  |
| `category_id` | FK `CATEGORY`                           | yes      | question  |
| `status`      | enum `pending` / `active` / `suspended` | yes      | derived   |
| `created_at`  | timestamp                               | yes      | generated |

### `CONTACT_PERSON`

| Attribute    | Type                   | Required | Source    |
| ------------ | ---------------------- | -------- | --------- |
| `id`         | UUID                   | yes      | generated |
| `offeror_id` | FK `OFFEROR`           | yes      | relation  |
| `first_name` | text                   | yes      | question  |
| `last_name`  | text                   | yes      | question  |
| `whatsapp`   | text, E.164 normalized | yes      | question  |
| `email`      | text                   | no       | question  |

### `LOCATION`

No delivery or pickup logistics fields: only enough to place the offeror on the map.
`locality_id` is typed via catalog FK (which implies `PROVINCE` via `LOCALITY.province_id`).

| Attribute     | Type          | Required | Source                           |
| ------------- | ------------- | -------- | -------------------------------- |
| `id`          | UUID          | yes      | generated                        |
| `offeror_id`  | FK `OFFEROR`  | yes      | relation                         |
| `address`     | text          | yes      | question                         |
| `locality_id` | FK `LOCALITY` | yes      | question                         |
| `latitude`    | decimal       | no       | question / best-effort geocoding |
| `longitude`   | decimal       | no       | question / best-effort geocoding |

### `OFFERING`

Describes **what** is offered. Polymorphic by `kind`. Common attributes are always
present; the type-specific attributes for each kind are listed below.

| Attribute     | Type                                    | Required | Source                       |
| ------------- | --------------------------------------- | -------- | ---------------------------- |
| `id`          | UUID                                    | yes      | generated                    |
| `offeror_id`  | FK `OFFEROR`                            | yes      | relation                     |
| `kind`        | enum `product` / `service` / `material` | yes      | question                     |
| `name`        | text                                    | yes      | question                     |
| `description` | text                                    | no       | question                     |
| `category_id` | FK `CATEGORY`                           | yes      | question                     |
| `photo_url`   | text                                    | no       | question                     |
| `available`   | boolean                                 | yes      | derived (`true` when active) |

#### Product-specific attributes

| Attribute            | Type                 | Required | Source   |
| -------------------- | -------------------- | -------- | -------- |
| `production_type_id` | FK `PRODUCTION_TYPE` | yes      | question |

#### Material-specific attributes

| Attribute            | Type                                | Required | Source   |
| -------------------- | ----------------------------------- | -------- | -------- |
| `material_condition` | enum `new` / `used` / `refurbished` | yes      | question |

#### Service-specific attributes

| Attribute          | Type                                 | Required | Source   |
| ------------------ | ------------------------------------ | -------- | -------- |
| `service_modality` | enum `in_person` / `remote` / `both` | yes      | question |

### `EXCHANGE_SETTINGS`

Single-row configuration entity for active platform parameters. It is a singleton
(fixed `id`) and has no foreign keys.

| Attribute          | Type             | Required | Source    |
| ------------------ | ---------------- | -------- | --------- |
| `id`               | UUID             | yes      | generated |
| `champa_value_ars` | decimal (150000) | yes      | config    |
| `rules_version`    | text             | yes      | config    |

### `EXCHANGE_UNIT`

Single source of truth for **how much is handed over for 1 CHAMPA**, valid for all
three offering kinds.

| Attribute             | Type                                                 | Required                | Source    |
| --------------------- | ---------------------------------------------------- | ----------------------- | --------- |
| `id`                  | UUID                                                 | yes                     | generated |
| `offering_id`         | FK `OFFERING`                                        | yes                     | relation  |
| `champa_equivalence`  | integer (1)                                          | yes                     | derived   |
| `measure_id`          | FK `MEASURE`                                         | yes if product/material | question  |
| `service_unit`        | enum `hour` / `session` / `workday` / `full_service` | yes if service          | question  |
| `quantity_per_champa` | decimal                                              | yes                     | question  |
| `unit_description`    | text                                                 | yes                     | derived   |
| `available`           | boolean                                              | yes                     | derived   |

### `CONSENT`

| Attribute                  | Type         | Required             | Source    |
| -------------------------- | ------------ | -------------------- | --------- |
| `id`                       | UUID         | yes                  | generated |
| `offeror_id`               | FK `OFFEROR` | yes                  | relation  |
| `rules_version`            | text         | yes                  | derived   |
| `rules_accepted`           | boolean      | yes                  | question  |
| `contact_sharing_accepted` | boolean      | yes                  | question  |
| `publication_accepted`     | boolean      | yes                  | question  |
| `newsletter_accepted`      | boolean      | no (default `false`) | question  |
| `created_at`               | timestamp    | yes                  | generated |

### `ONBOARDING_SUBMISSION`

| Attribute     | Type                                    | Required | Source    |
| ------------- | --------------------------------------- | -------- | --------- |
| `id`          | UUID                                    | yes      | generated |
| `offeror_id`  | FK `OFFEROR`                            | no       | relation  |
| `received_at` | timestamp                               | yes      | generated |
| `status`      | enum `received` / `loaded` / `rejected` | yes      | derived   |
| `source`      | text (form, spreadsheet, app)           | yes      | derived   |
| `loaded_by`   | text                                    | no       | derived   |
| `raw_payload` | json                                    | yes      | generated |

## Relationships and cardinalities

| Relationship                                   | Cardinality | Notes                                   |
| ---------------------------------------------- | ----------- | --------------------------------------- |
| `OFFEROR` → `CONTACT_PERSON`                   | 1:N         | minimum 1 at onboarding                 |
| `OFFEROR` → `LOCATION`                         | 1:N         | minimum 1 at onboarding                 |
| `OFFEROR` → `OFFERING`                         | 1:N         | minimum 1 at onboarding                 |
| `OFFEROR` → `CONSENT`                          | 1:N         | versioned                               |
| `OFFEROR` → `CATEGORY`                         | N:1         | required                                |
| `LOCATION` → `LOCALITY`                        | N:1         | required                                |
| `LOCALITY` → `PROVINCE`                        | N:1         | required                                |
| `OFFERING` → `EXCHANGE_UNIT`                   | 1:N         | minimum 1                               |
| `OFFERING` → `CATEGORY`                        | N:1         | required                                |
| `OFFERING` (product) → `PRODUCTION_TYPE`       | N:1         | required for products only              |
| `EXCHANGE_UNIT` (product/material) → `MEASURE` | N:1         | required for products and materials     |
| `ONBOARDING_SUBMISSION` → `OFFEROR`            | 0..1:1      | linked when the submission is processed |

### Constraints

- An `OFFEROR` must have at least one `CONTACT_PERSON`, one `LOCATION`, and one
  `OFFERING` to become `active`.
- `PRODUCTION_TYPE` applies only to `OFFERING.kind = product`. No type-specific
  attribute lives on `OFFEROR`.
- `EXCHANGE_UNIT.champa_equivalence` is always 1 at onboarding; the active
  CHAMPA value lives in `EXCHANGE_SETTINGS.champa_value_ars` (currently 150,000 ARS).
- `CONSENT.contact_sharing_accepted` is required before any match can reveal the
  offeror's WhatsApp number.

## Derived fields (never asked)

| Field                                  | Rule                                                                                                                             |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `OFFEROR.status`                       | `pending` until the submission is processed and validated                                                                        |
| `OFFERING.available`                   | `true` when active (no stock or expiration tracking)                                                                             |
| `EXCHANGE_UNIT.unit_description`       | composed from `quantity_per_champa` / `measure_id` / `service_unit`                                                              |
| `EXCHANGE_UNIT.champa_equivalence`     | 1 at onboarding, positive integer                                                                                                |
| `EXCHANGE_UNIT.available`              | mirrors `OFFERING.available`                                                                                                     |
| `CONSENT.rules_version`                | copied from `EXCHANGE_SETTINGS.rules_version` at consent time (snapshot, so a later rules change does not rewrite past consents) |
| IDs, timestamps, `loaded_by`, `source` | generated or derived                                                                                                             |

## ER Diagram

```mermaid
erDiagram
  OFFEROR ||--o{ CONTACT_PERSON : "has"
  OFFEROR ||--o{ LOCATION : "located at"
  OFFEROR ||--o{ OFFERING : "offers"
  OFFEROR ||--o{ CONSENT : "accepts"
  OFFEROR }o--|| CATEGORY : "classified as"

  LOCATION }o--|| LOCALITY : "in locality"
  LOCALITY }o--|| PROVINCE : "belongs to"

  OFFERING ||--o{ EXCHANGE_UNIT : "exchanged in"
  OFFERING }o--|| CATEGORY : "categorized as"
  OFFERING }o--o| PRODUCTION_TYPE : "production type (product only)"
  EXCHANGE_UNIT }o--o| MEASURE : "measured in (product/material)"

  ONBOARDING_SUBMISSION |o--o| OFFEROR : "generates"

  OFFEROR {
    uuid id PK
    enum type "venture | person"
    text trade_name
    uuid category_id FK
    enum status "pending | active | suspended"
    timestamp created_at
  }

  CONTACT_PERSON {
    uuid id PK
    uuid offeror_id FK
    text first_name
    text last_name
    text whatsapp "E.164"
    text email "nullable"
  }

  LOCATION {
    uuid id PK
    uuid offeror_id FK
    text address
    uuid locality_id FK
    decimal latitude "nullable"
    decimal longitude "nullable"
  }

  OFFERING {
    uuid id PK
    uuid offeror_id FK
    enum kind "product | service | material"
    text name
    text description "nullable"
    uuid category_id FK
    text photo_url "nullable"
    boolean available
    uuid production_type_id FK "product only"
    enum material_condition "new | used | refurbished (material)"
    enum service_modality "in_person | remote | both (service)"
  }

  EXCHANGE_SETTINGS {
    uuid id PK
    decimal champa_value_ars
    text rules_version
  }

  EXCHANGE_UNIT {
    uuid id PK
    uuid offering_id FK
    integer champa_equivalence
    uuid measure_id FK "product and material"
    enum service_unit "hour | session | workday | full_service (service)"
    decimal quantity_per_champa
    text unit_description
    boolean available
  }

  CONSENT {
    uuid id PK
    uuid offeror_id FK
    text rules_version
    boolean rules_accepted
    boolean contact_sharing_accepted
    boolean publication_accepted
    boolean newsletter_accepted
    timestamp created_at
  }

  ONBOARDING_SUBMISSION {
    uuid id PK
    uuid offeror_id FK "nullable"
    timestamp received_at
    enum status "received | loaded | rejected"
    text source
    text loaded_by "nullable"
    json raw_payload
  }

  CATEGORY {
    uuid id PK
    text name
  }

  PROVINCE {
    uuid id PK
    text name
  }

  LOCALITY {
    uuid id PK
    uuid province_id FK
    text name
  }

  PRODUCTION_TYPE {
    uuid id PK
    text name
  }

  MEASURE {
    uuid id PK
    text name
  }
```

## Questionnaire (Google Forms)

**Form title:** Offeror onboarding — Exchange network

**Form description:** _Exchanges are coordinated directly between people: the
platform makes the match and shares the contacts. It does not include shipping or
pickup. Each exchange unit is worth 1 CHAMPA (currently 150,000 ARS)._

### Section 1 — About who offers

| #   | Question                                             | Field type                                                     | Required | Maps to                                                                |
| --- | ---------------------------------------------------- | -------------------------------------------------------------- | -------- | ---------------------------------------------------------------------- |
| 1   | Are you offering as a venture or as a person?        | Multiple choice: Venture / Person                              | yes      | `OFFEROR.type`                                                         |
| 2   | Venture name (or your name if you offer as a person) | Short answer                                                   | yes      | `OFFEROR.trade_name`                                                   |
| 3   | First name                                           | Short answer                                                   | yes      | `CONTACT_PERSON.first_name`                                            |
| 4   | Last name                                            | Short answer                                                   | yes      | `CONTACT_PERSON.last_name`                                             |
| 5   | Main category                                        | Multiple choice: the 8 catalog values                          | yes      | `OFFEROR.category_id`                                                  |
| 6   | WhatsApp with country code                           | Short answer (e.g. +54 9 11 1234-5678)                         | yes      | `CONTACT_PERSON.whatsapp`                                              |
| 7   | Email                                                | Short answer                                                   | no       | `CONTACT_PERSON.email`                                                 |
| 8   | Address                                              | Short answer                                                   | yes      | `LOCATION.address`                                                     |
| 9   | Province                                             | Dropdown (`PROVINCE` catalog, used to disambiguate `LOCALITY`) | yes      | disambiguates `LOCALITY.province_id` (`LOCATION` stores `locality_id`) |
| 10  | Locality                                             | Short answer (normalized to `LOCALITY` on import)              | yes      | `LOCATION.locality_id`                                                 |
| 11  | Google Maps link or coordinates                      | Short answer                                                   | no       | `LOCATION.latitude`, `longitude`                                       |

### Section 2 — What you offer

Repeat this section for each offering (up to 3–4).

#### Common to every kind

| #   | Question                                  | Field type                                    | Required | Maps to                |
| --- | ----------------------------------------- | --------------------------------------------- | -------- | ---------------------- |
| 1   | What are you offering?                    | Multiple choice: Product / Service / Material | yes      | `OFFERING.kind`        |
| 2   | Name of the product, service, or material | Short answer                                  | yes      | `OFFERING.name`        |
| 3   | Description                               | Paragraph                                     | no       | `OFFERING.description` |
| 4   | Category                                  | Multiple choice: the 8 `CATEGORY` values      | yes      | `OFFERING.category_id` |
| 5   | Photo                                     | File upload                                   | no       | `OFFERING.photo_url`   |

#### If Product

| #   | Question                            | Field type                            | Required | Maps to                             |
| --- | ----------------------------------- | ------------------------------------- | -------- | ----------------------------------- |
| 6   | Production type                     | Multiple choice: the 5 catalog values | yes      | `OFFERING.production_type_id`       |
| 7   | Measure                             | Multiple choice: kg / liter / unit    | yes      | `EXCHANGE_UNIT.measure_id`          |
| 8   | Exact quantity included in 1 CHAMPA | Number                                | yes      | `EXCHANGE_UNIT.quantity_per_champa` |

#### If Material

| #   | Question                            | Field type                                         | Required | Maps to                             |
| --- | ----------------------------------- | -------------------------------------------------- | -------- | ----------------------------------- |
| 6   | Condition                           | Multiple choice: New / Used / Refurbished          | yes      | `OFFERING.material_condition`       |
| 7   | Measure                             | Multiple choice: kg / liter / unit / meter / other | yes      | `EXCHANGE_UNIT.measure_id`          |
| 8   | Exact quantity included in 1 CHAMPA | Number                                             | yes      | `EXCHANGE_UNIT.quantity_per_champa` |

#### If Service

| #   | Question                                     | Field type                                               | Required | Maps to                             |
| --- | -------------------------------------------- | -------------------------------------------------------- | -------- | ----------------------------------- |
| 6   | Unit                                         | Multiple choice: Hour / Session / Workday / Full service | yes      | `EXCHANGE_UNIT.service_unit`        |
| 7   | Exact quantity of units included in 1 CHAMPA | Number                                                   | yes      | `EXCHANGE_UNIT.quantity_per_champa` |
| 8   | Modality                                     | Multiple choice: In person / Remote / Both               | yes      | `OFFERING.service_modality`         |

### Section 3 — Rules and authorizations

| #   | Question                                                                                                 | Field type | Required | Maps to                            |
| --- | -------------------------------------------------------------------------------------------------------- | ---------- | -------- | ---------------------------------- |
| 1   | I accept the exchange rules (both sides exchange the same amount of CHAMPA; proposals expire after 48 h) | Checkbox   | yes      | `CONSENT.rules_accepted`           |
| 2   | I authorize the platform to share my WhatsApp number with my matched person                              | Checkbox   | yes      | `CONSENT.contact_sharing_accepted` |
| 3   | I authorize publishing my venture, locality, and offer in the catalog                                    | Checkbox   | yes      | `CONSENT.publication_accepted`     |
| 4   | I want to receive news by email                                                                          | Checkbox   | no       | `CONSENT.newsletter_accepted`      |
| 5   | Notes                                                                                                    | Paragraph  | no       | `raw_payload`                      |

## Validation rules

- WhatsApp: normalize to digits with country code (E.164); reject if not parseable.
- Coordinates: if provided, parse `lat, lng` text or extract from a Google Maps link;
  if omitted, best-effort geocoding from `address + locality + province` with
  manual review during onboarding.
- `OFFERING.kind = product`: require `production_type_id`, `measure_id`, and `quantity_per_champa`.
- `OFFERING.kind = material`: require `material_condition`, `measure_id`, and `quantity_per_champa`.
- `OFFERING.kind = service`: require `service_unit`, `quantity_per_champa`, and `service_modality`.
- All three required consents (`rules_accepted`, `contact_sharing_accepted`,
  `publication_accepted`) must be checked before the offeror can be `active` and
  before a match can reveal contact data.
