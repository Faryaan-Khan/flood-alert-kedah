# Stakeholders and personas

## Stakeholders

| Stakeholder | Interest | Influence | Main needs |
|---|---|---|---|
| Residents in flood-prone areas | high | low | early, trustworthy alerts for *their* street; quick way to report; route to shelter |
| General public / visitors | medium | low | see the flood situation without an account |
| Admins (district disaster committee, volunteers) | high | high | small, prioritised review queue; safe way to issue alerts; dashboard |
| Agencies (NADMA, JPS, APM, MetMalaysia) | medium | high | machine-readable, signed alerts in a standard format (CAP 1.2) |
| Relief-centre operators | medium | medium | residents directed to open centres with capacity |
| Bigger alert platforms (e.g. MyDIMS, Google Public Alerts) | medium | high | feed they can ingest without custom integration |
| Course lecturer and reviewers | high | high | reproducible evidence for every claim in the paper |
| Developers / maintainers | high | high | clear architecture, tests, CI, low running cost |

## Personas

### Aisyah, resident, Pendang (primary)
34, works in a shop, Android phone with prepaid data. In the 2024 floods she heard about rising water from a WhatsApp group an hour late.
**Goals:** know early if *her* road will flood; find an open relief centre for her family and elderly father.
**Frustrations:** district-wide alerts that are usually about somewhere else; forwarded messages she can't trust; no signal at the worst moment.

### Encik Rahman, district admin, Kota Setar
52, volunteer coordinator. During a flood he gets hundreds of messages and photos.
**Goals:** publish accurate alerts fast; don't miss real reports; never send a false evacuation order.
**Frustrations:** checking every report by hand; fake or old photos; pressure to act alone.

### Dr Lim, agency integration engineer
Runs an alert aggregation system.
**Goals:** pull verified community alerts in a standard format and trust where they came from.
**Frustrations:** scraping web pages; no signatures; one-off APIs.

### Hammad, developer
Team member extending the project.
**Goals:** run everything locally with no cloud account; know which code implements which requirement; tests that catch rule mistakes.
