# Station development

Menu "Phát triển trạm" for the platform, "Mở trạm mới" for partners. Every screen reads real records, nothing is stored twice: the stage of a station is computed from its proposal, its resources, its installation check and its launch requests.

## Stages

| Step | Stage | Condition | Who acts |
| --- | --- | --- | --- |
| 1 | `proposal_review`, `proposal_revision` | The proposal is not approved yet | platform, partner |
| 2 | `assign_partner` | The station has no partner | platform |
| 3 | `resources` | No resources were generated | platform |
| 4 | `installation` | The installation check has not passed, so the status is not `ready` | partner |
| 5 | `preparation`, `launch_returned` | Setup and checklist, until a launch request is sent | partner |
| 6 | `launch_review` | A launch request is waiting | platform |

A rejected proposal and a station that was opened, suspended or closed are not in the list. `developmentStage` in `siteDevelopmentPolicy.ts` holds the rule.

## API

- `GET /v1/franchise/site-development/pipeline`: `projects` with stage and progress, `approvals` with proposals, resource changes, launch requests and dossiers that have submitted costs or documents.
- `POST /v1/franchise/location-proposals/{id}/milestones` and `PATCH …/milestones/{milestoneId}`: progress continues after approval. A new date cannot be later than the planned opening of the station. Each change is an event of the proposal. A rejected proposal is closed.
- `GET /v1/franchise/location-proposals?id=`: one proposal, for links from other screens.
- `GET /v1/franchise/site-development/tasks?overdue=true`: open tasks past their date. Days are counted in Vietnam time.
- `GET /v1/tenancy/location-status-history`: who changed the status of which station, when and why.

Partners see only their own stations. No migration is needed.
