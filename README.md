# @simple-commenter/n8n-nodes-simple-commenter

An n8n community node package for [Simple Commenter](https://www.simplecommenter.com), the tool clients use to leave feedback directly on a website.

You connect it with one automation key. The trigger signs itself up with Simple Commenter when a workflow is published and removes itself when the workflow is unpublished, so you never add a webhook, a token or an HTTP Request node by hand.

[n8n](https://n8n.io/) is a [fair-code licensed](https://docs.n8n.io/n8n-community-license/) workflow automation platform.

[Installation](#installation) · [Credentials](#credentials) · [Nodes](#nodes) · [Usage](#usage) · [Compatibility](#compatibility) · [Resources](#resources) · [Development](#development)

## Installation

Follow the [installation guide](https://docs.n8n.io/integrations/community-nodes/installation/) in the n8n community nodes documentation. On a self-hosted n8n, an owner or admin opens **Settings > Community nodes**, clicks **Install** and enters `@simple-commenter/n8n-nodes-simple-commenter`.

## Credentials

One credential, **Simple Commenter API**, with two fields.

| Field | What to enter |
| --- | --- |
| Automation Key | In Simple Commenter open **Project Settings > Integrations**, click **Webhook**, and under **Automation key** click **Create key**. The key is shown once. Only the workspace owner can create one. |
| Base URL | Leave it on `https://www.simplecommenter.com` unless your dashboard runs on another address. |

The key is sent in the `X-Integration-Token` header. It works for every project of the workspace, reads and changes feedback, and manages its own hooks. It opens nothing else. Revoking the key in Simple Commenter stops it at once and removes every hook it signed up.

## Nodes

### Simple Commenter Trigger

Starts a workflow on one of four events.

| Event | Starts when |
| --- | --- |
| New Comment | Someone leaves new feedback |
| New Reply | Someone replies to a comment |
| Status or Priority Changed | A comment's status or priority changes |
| Dev Brief Ready | The AI dev brief of a comment has been written, a few seconds after the comment |

Add the **Project** filter to start on one project only. Without it the trigger starts on every project.

The event arrives as the item itself, so later nodes read `{{ $json.commentId }}`, `{{ $json.publicKey }}`, `{{ $json.text }}` and so on. The fields are listed in the [payload reference](https://www.simplecommenter.com/docs/integrations/webhooks#payload-reference).

### Simple Commenter

| Operation | What it does |
| --- | --- |
| Reply | Adds a reply to a comment, under a name you choose |
| Update | Changes the status, the priority (low, normal or high) or both |
| Create | Adds a comment to a project |
| Get | Reads one comment with its replies |

Every operation takes a **Project** and, except Create, a **Comment ID**. After a trigger, map `{{ $json.publicKey }}` to Project and `{{ $json.commentId }}` to Comment ID.

The node can also be used as a tool by an AI agent.

## Usage

Replies and status changes made by this node do not start the triggers, so a workflow that replies or changes a status cannot start itself.

A comment made with **Create** does start **New Comment**. Do not use Create in a workflow that New Comment starts, or the workflow runs in a loop.

Simple Commenter sends events only to a public `https` address. A self-hosted n8n behind a proxy or a tunnel needs `WEBHOOK_URL` set to its public address, or publishing the workflow is refused with "url must start with https". For the same reason **Listen for test event** works only when n8n's test address is public.

Answer an event within 30 seconds. n8n does that by itself, because the trigger answers as soon as the event is received.

Three ready-made workflows use these nodes: AI triage with Claude and Slack, a scope check for agencies, and a Google Sheets log.

## Compatibility

Built against `n8n-workflow` 3.6.2 and run on n8n 2.50.16. The package has no runtime dependencies.

## Resources

- [Automation key and hooks](https://www.simplecommenter.com/docs/integrations/automation), the API these nodes use
- [n8n community nodes documentation](https://docs.n8n.io/integrations/#community-nodes)

## Development

```bash
npm install
```

```bash
npm run build
```

```bash
npm run lint
```

```bash
npm test
```

`npm run lint` is n8n's own linter (`n8n-node lint`) with its default rules, which n8n requires for a verified node. Leave `eslint.config.mjs` and `"strict": true` in `package.json` as they are.

`npm test` builds the package and runs the built nodes against a small stand-in for the Simple Commenter API on this machine. n8n is not started: the test file stands in for the few n8n functions the nodes call, and sends real HTTP requests with the header the credential file declares. Nothing leaves the machine and no account is needed.

`npm run dev` starts n8n in Docker with the nodes loaded. To try them without Docker, pack the package and unpack it into a self-hosted n8n's `~/.n8n/nodes/node_modules/@simple-commenter/n8n-nodes-simple-commenter` folder, then restart n8n.

Files:

- `credentials/SimpleCommenterApi.credentials.ts` is the key, the base address and the key test.
- `nodes/SimpleCommenter/GenericFunctions.ts` makes every API call and turns a refusal into a message a person can act on.
- `nodes/SimpleCommenter/SimpleCommenterTrigger.node.ts` and `SimpleCommenter.node.ts` are the two nodes.
