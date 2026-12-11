# Documentation

| Start here if you are… | Read |
|---|---|
| a resident, visitor or admin | [User guide](user-guide.md) |
| reviewing the requirements | [Software Requirements Specification](requirements/README.md) |
| learning the architecture | [Architecture](architecture.md) → [Diagrams](diagrams/README.md) → [Decision records](adr/README.md) |
| checking the research claims | [Verification](verification.md), [Targeting and fan-out](targeting-and-fanout.md), [Evaluation results](../results/README.md) |
| integrating with the alert feed | [Dispatcher API and CAP feed](api.md) |
| assessing security | [Security, abuse resistance and availability](security.md) |
| deploying your own copy | [Deployment](deployment.md) |
| contributing | [CONTRIBUTING](../CONTRIBUTING.md) |

## Map of this folder

```
docs/
├── README.md                  this index
├── requirements/              SRS: stakeholders, FR, NFR, MoSCoW, use cases, user stories, traceability
├── diagrams/                  Mermaid diagrams (C4, sequence, state, ER, pipeline)
├── adr/                       architecture decision records
├── architecture.md            components, flows, data model, scaling
├── verification.md            automatic verification score and thresholds
├── corroboration-score.md     crowd-corroboration component
├── targeting-and-fanout.md    geohash targeting, fan-out strategies, safe routing
├── api.md                     dispatcher API and open feeds
├── security.md                threat model and defences
├── deployment.md              going live
├── user-guide.md              how to use the app
└── images/                    screenshots
```
