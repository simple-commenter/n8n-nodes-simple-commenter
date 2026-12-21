'use strict';

// Runs the built nodes against a small stand-in for the Simple Commenter API on
// this machine. n8n itself is not started: `context` below stands in for the few
// n8n functions the nodes call, and sends real HTTP requests carrying the header
// the credential file declares. Nothing leaves the machine.
const assert = require('node:assert/strict');
const http = require('node:http');
const { after, before, beforeEach, describe, it } = require('node:test');

const { SimpleCommenterApi } = require('../dist/credentials/SimpleCommenterApi.credentials.js');
const { SimpleCommenter } = require('../dist/nodes/SimpleCommenter/SimpleCommenter.node.js');
const {
	SimpleCommenterTrigger,
} = require('../dist/nodes/SimpleCommenter/SimpleCommenterTrigger.node.js');

const KEY = 'a'.repeat(64);
const NO_PLAN_KEY = 'b'.repeat(64);
const OTHER_TOKEN = 'c'.repeat(64);
const seen = [];
let hooks = [];
let baseUrl;

// The API keeps a hook's project as its own id, not as the public key it was signed up with.
const PROJECT_IDS = { sc_0a: '64f0a1b2c3d4e5f601234567' };
const comment = {
	type: 'comment',
	commentId: 'c1',
	commentNumber: 7,
	publicKey: 'sc_0a',
	projectId: 'web',
	text: 'Buy button does nothing',
	date: '2026-12-01T10:00:00.000Z',
};

const routes = {
	'GET /api/external/hooks': () => [200, { workspace: 'Acme Studio', hooks }],
	'POST /api/external/hooks': (body) => {
		if (!/^https:/.test(body.url)) return [400, { error: 'url must start with https' }];
		const projectId = body.projectId ? PROJECT_IDS[body.projectId] : null;
		if (body.projectId && !projectId) return [404, { error: 'Project not found' }];
		const same = hooks.find(
			(hook) => hook.url === body.url && hook.event === body.event && hook.projectId === projectId,
		);
		if (same) return [200, same];
		const hook = {
			id: `hook-${hooks.length + 1}`,
			event: body.event,
			url: body.url,
			projectId,
			createdAt: '2026-12-20T10:30:00.000Z',
		};
		hooks.push(hook);
		return [201, hook];
	},
	'GET /api/external/hooks/projects': () => [
		200,
		{ projects: [{ id: 'sc_0a', name: 'Web', domain: 'web.example.test' }] },
	],
	'POST /api/external/comments/reply': (body) => [
		200,
		{
			success: true,
			reply: {
				id: 'r1',
				text: body.text,
				date: '2026-12-01T11:00:00.000Z',
				author: { name: body.name || 'AI Agent' },
				attachments: [],
			},
		},
	],
	'POST /api/external/comments/update': (body) => [
		200,
		{
			success: true,
			comment: {
				id: body.commentId,
				status: body.status || 'todo',
				priority: body.priority || 'normal',
				previousStatus: 'todo',
				previousPriority: 'normal',
			},
		},
	],
	'POST /api/external/comments/create': (body) => [
		200,
		{
			success: true,
			comment: {
				id: 'c9',
				commentNumber: 9,
				page: body.page || '/',
				text: body.text,
				priority: body.priority || 'normal',
			},
		},
	],
	'GET /api/external/comments/c1': () => [
		200,
		{ comment: { id: 'c1', commentNumber: 7, text: comment.text, replies: [], replyCount: 0 } },
	],
};

const server = http.createServer((req, res) => {
	let raw = '';
	req.on('data', (chunk) => {
		raw += chunk;
	});
	req.on('end', () => {
		const url = new URL(req.url, 'http://stub');
		const body = raw ? JSON.parse(raw) : null;
		const key = req.headers['x-integration-token'];
		seen.push({
			method: req.method,
			path: url.pathname,
			query: Object.fromEntries(url.searchParams),
			body,
			key,
		});
		const send = (status, json) => {
			res.writeHead(status, { 'content-type': 'application/json' });
			res.end(JSON.stringify(json));
		};
		if (key === NO_PLAN_KEY) {
			return send(403, {
				error: "This workspace's plan does not include integrations.",
				code: 'plan_required',
			});
		}
		if (key === OTHER_TOKEN) return send(403, { error: 'Insufficient permissions' });
		if (key !== KEY) return send(401, { error: 'Invalid integration token' });
		if (req.method === 'DELETE' && url.pathname.startsWith('/api/external/hooks/')) {
			const id = decodeURIComponent(url.pathname.split('/').pop());
			const removed = hooks.some((hook) => hook.id === id);
			hooks = hooks.filter((hook) => hook.id !== id);
			return send(200, { removed });
		}
		const route = routes[`${req.method} ${url.pathname}`];
		if (!route) return send(404, { error: 'Comment not found' });
		return send(...route(body, url.searchParams));
	});
});

/** Works out `={{ ... }}` values of the credential file the way n8n does, with $credentials in reach. */
const resolve = (value, credentials) =>
	typeof value === 'string' && value.startsWith('=')
		? value
				.slice(1)
				.replace(/\{\{(.+?)\}\}/g, (_, code) =>
					new Function('$credentials', `return (${code})`)(credentials),
				)
		: value;

const authHeaders = (credentials) =>
	Object.fromEntries(
		Object.entries(new SimpleCommenterApi().authenticate.properties.headers).map(
			([name, value]) => [name, resolve(value, credentials)],
		),
	);

/** The few n8n functions the nodes call. Requests are real and go to the stand-in server. */
function context({
	parameters = {},
	credentials = { apiKey: KEY, baseUrl },
	staticData = {},
	webhookUrl = 'https://n8n.example.test/webhook/abc/webhook',
	items = [{ json: {} }],
	body,
	continueOnFail = false,
} = {}) {
	const node = {
		id: 'n1',
		name: 'Simple Commenter',
		type: 'simpleCommenter',
		typeVersion: 1,
		position: [0, 0],
		parameters: {},
	};
	return {
		staticData,
		getNode: () => node,
		// execute: (name, itemIndex, fallback). Webhook methods: (name, fallback).
		getNodeParameter(name, indexOrFallback, fallback) {
			const values = Array.isArray(parameters) ? parameters[indexOrFallback] : parameters;
			if (name in values) return values[name];
			return typeof indexOrFallback === 'number' ? fallback : indexOrFallback;
		},
		getCredentials: async () => credentials,
		getNodeWebhookUrl: () => webhookUrl,
		getWorkflowStaticData: () => staticData,
		getInputData: () => items,
		continueOnFail: () => continueOnFail,
		getBodyData: () => body,
		helpers: {
			returnJsonArray: (data) => [].concat(data).map((json) => ({ json })),
			async httpRequestWithAuthentication(credentialType, options) {
				assert.equal(credentialType, 'simpleCommenterApi');
				// The nodes read the status themselves, so n8n must not throw on a refusal.
				assert.equal(options.returnFullResponse, true);
				assert.equal(options.ignoreHttpStatusErrors, true);
				const url = new URL(options.url);
				for (const [name, value] of Object.entries(options.qs || {})) {
					url.searchParams.set(name, value);
				}
				const response = await fetch(url, {
					method: options.method,
					headers: {
						...authHeaders(credentials),
						...(options.body ? { 'content-type': 'application/json' } : {}),
					},
					body: options.body ? JSON.stringify(options.body) : undefined,
				});
				const text = await response.text();
				return { statusCode: response.status, body: text ? JSON.parse(text) : undefined };
			},
		},
	};
}

const last = () => seen[seen.length - 1];
const trigger = new SimpleCommenterTrigger();
const action = new SimpleCommenter();
const hook = trigger.webhookMethods.default;
const property = (node, name, operation) =>
	node.description.properties.find(
		(entry) =>
			entry.name === name &&
			(!operation || entry.displayOptions.show.operation.includes(operation)),
	);

before(async () => {
	await new Promise((done) => server.listen(0, '127.0.0.1', done));
	baseUrl = `http://127.0.0.1:${server.address().port}`;
});
after(() => new Promise((done) => server.close(done)));
beforeEach(() => {
	seen.length = 0;
	hooks = [];
});

describe('credential', () => {
	const credential = new SimpleCommenterApi();

	it('is one secret key and a base address that defaults to simplecommenter.com', () => {
		const [key, base] = credential.properties;
		assert.deepEqual(
			credential.properties.map((entry) => entry.name),
			['apiKey', 'baseUrl'],
		);
		assert.equal(key.typeOptions.password, true);
		assert.equal(base.default, 'https://www.simplecommenter.com');
	});

	it('tests a key by listing its hooks, with the key in X-Integration-Token', async () => {
		// A trailing slash on the base address must not double up.
		const credentials = { apiKey: KEY, baseUrl: `${baseUrl}/` };
		const { request } = credential.test;
		const response = await fetch(resolve(request.baseURL, credentials) + request.url, {
			method: request.method,
			headers: authHeaders(credentials),
		});
		assert.equal((await response.json()).workspace, 'Acme Studio');
		assert.deepEqual(
			{ method: last().method, path: last().path, key: last().key },
			{ method: 'GET', path: '/api/external/hooks', key: KEY },
		);
	});
});

describe('trigger', () => {
	const events = ['comment', 'reply', 'status_update', 'brief_ready'];

	it('offers the four events and takes a POST on its own address', () => {
		assert.deepEqual(
			property(trigger, 'event').options.map((option) => option.value),
			events,
		);
		assert.deepEqual(trigger.description.webhooks, [
			{ name: 'default', httpMethod: 'POST', responseMode: 'onReceived', path: 'webhook' },
		]);
		assert.deepEqual(trigger.description.credentials, [
			{ name: 'simpleCommenterApi', required: true },
		]);
		assert.deepEqual(trigger.description.inputs, []);
	});

	for (const event of events) {
		it(`signs its own hook up for "${event}" and removes it again`, async () => {
			const ctx = context({ parameters: { event } });
			assert.equal(await hook.checkExists.call(ctx), false);

			assert.equal(await hook.create.call(ctx), true);
			assert.deepEqual(
				{ method: last().method, path: last().path, body: last().body },
				{
					method: 'POST',
					path: '/api/external/hooks',
					body: { url: 'https://n8n.example.test/webhook/abc/webhook', event },
				},
			);
			assert.equal(ctx.staticData.hookId, 'hook-1');
			assert.equal(hooks.length, 1);
			assert.equal(await hook.checkExists.call(ctx), true);

			assert.equal(await hook.delete.call(ctx), true);
			assert.deepEqual(
				{ method: last().method, path: last().path },
				{ method: 'DELETE', path: '/api/external/hooks/hook-1' },
			);
			assert.deepEqual(hooks, []);
			assert.equal(ctx.staticData.hookId, undefined);
			assert.equal(await hook.checkExists.call(ctx), false);
		});
	}

	it('narrows a hook to the project of its filter, and sends none without one', async () => {
		const filtered = (filters) => context({ parameters: { event: 'comment', filters } });
		await hook.create.call(filtered({ projectId: 'sc_0a' }));
		assert.equal(last().body.projectId, 'sc_0a');
		await hook.create.call(filtered({ projectId: '' }));
		assert.equal('projectId' in last().body, false);
	});

	it('finds its hook again by address and event when n8n restarts', async () => {
		await hook.create.call(context({ parameters: { event: 'comment' } }));
		const restarted = context({ parameters: { event: 'comment' } });
		assert.equal(await hook.checkExists.call(restarted), true);
		assert.equal(restarted.staticData.hookId, 'hook-1');
		// Another event at the same address, or the same event at another address, is not this node's hook.
		assert.equal(await hook.checkExists.call(context({ parameters: { event: 'reply' } })), false);
		const elsewhere = context({
			parameters: { event: 'comment' },
			webhookUrl: 'https://n8n.example.test/webhook-test/abc/webhook',
		});
		assert.equal(await hook.checkExists.call(elsewhere), false);
	});

	it('forgets a hook that Simple Commenter no longer has, so n8n signs up a new one', async () => {
		const ctx = context({ parameters: { event: 'comment' }, staticData: { hookId: 'hook-gone' } });
		assert.equal(await hook.checkExists.call(ctx), false);
		assert.equal(ctx.staticData.hookId, undefined);
	});

	it('removes nothing when it never signed a hook up', async () => {
		assert.equal(await hook.delete.call(context({ parameters: { event: 'comment' } })), true);
		assert.equal(seen.length, 0);
	});

	it('passes on why an address was refused', async () => {
		const local = context({
			parameters: { event: 'comment' },
			webhookUrl: 'http://localhost:5678/webhook/abc/webhook',
		});
		await assert.rejects(hook.create.call(local), /url must start with https/);
		assert.equal(local.staticData.hookId, undefined);
	});

	it('hands the event to the workflow as one item', async () => {
		const result = await trigger.webhook.call(context({ body: comment }));
		assert.deepEqual(result, { workflowData: [[{ json: comment }]] });
	});

	it('fills the Project dropdown of its filter', async () => {
		assert.deepEqual(await trigger.methods.loadOptions.getProjects.call(context()), [
			{ name: 'Web', value: 'sc_0a', description: 'web.example.test' },
		]);
		assert.equal(last().path, '/api/external/hooks/projects');
		const [project] = property(trigger, 'filters').options;
		assert.equal(project.name, 'projectId');
		assert.equal(project.typeOptions.loadOptionsMethod, 'getProjects');
	});
});

describe('actions', () => {
	const run = async (parameters, extra = {}) => {
		const [items] = await action.execute.call(
			context({ parameters: { resource: 'comment', projectId: 'sc_0a', ...parameters }, ...extra }),
		);
		return items;
	};

	it('replies to a comment under a chosen name', async () => {
		const [item] = await run({
			operation: 'reply',
			commentId: 'c1',
			text: 'Fixed',
			additionalFields: { name: 'Support team' },
		});
		assert.deepEqual(
			{ method: last().method, path: last().path, body: last().body },
			{
				method: 'POST',
				path: '/api/external/comments/reply',
				body: { domainId: 'sc_0a', commentId: 'c1', text: 'Fixed', name: 'Support team' },
			},
		);
		assert.deepEqual(
			{ id: item.json.id, commentId: item.json.commentId, text: item.json.text },
			{ id: 'r1', commentId: 'c1', text: 'Fixed' },
		);
		assert.deepEqual(item.pairedItem, { item: 0 });

		await run({ operation: 'reply', commentId: 'c1', text: 'Fixed' });
		assert.deepEqual(last().body, { domainId: 'sc_0a', commentId: 'c1', text: 'Fixed' });
	});

	it('changes status, priority or both, and refuses to send nothing', async () => {
		const update = (updateFields) => run({ operation: 'update', commentId: 'c1', updateFields });
		assert.equal((await update({ priority: 'high' }))[0].json.priority, 'high');
		assert.equal(last().path, '/api/external/comments/update');
		assert.deepEqual(last().body, { domainId: 'sc_0a', commentId: 'c1', priority: 'high' });
		await update({ status: 'done', priority: 'low' });
		assert.deepEqual(last().body, {
			domainId: 'sc_0a',
			commentId: 'c1',
			status: 'done',
			priority: 'low',
		});

		const sent = seen.length;
		await assert.rejects(update({}), /Set a status, a priority or both/);
		await assert.rejects(update({ status: '' }), /Set a status, a priority or both/);
		assert.equal(seen.length, sent);
	});

	it('offers only the priorities the dashboard shows', () => {
		for (const [collection, operation] of [
			['updateFields', 'update'],
			['additionalFields', 'create'],
		]) {
			const field = property(action, collection, operation).options.find(
				(entry) => entry.name === 'priority',
			);
			assert.deepEqual(
				field.options.map((option) => option.value),
				['low', 'normal', 'high'],
			);
		}
	});

	it('creates a comment with only the fields that were filled in', async () => {
		const [item] = await run({
			operation: 'create',
			text: 'Footer link is broken',
			additionalFields: { page: '/pricing', title: '' },
		});
		assert.deepEqual(
			{ method: last().method, path: last().path, body: last().body },
			{
				method: 'POST',
				path: '/api/external/comments/create',
				body: { domainId: 'sc_0a', text: 'Footer link is broken', page: '/pricing' },
			},
		);
		assert.equal(item.json.id, 'c9');
	});

	it('warns that Create starts the New Comment trigger', () => {
		const create = property(action, 'operation').options.find(
			(option) => option.value === 'create',
		);
		assert.match(create.description, /starts the New Comment trigger/);
		assert.match(property(action, 'createNotice').displayName, /New Comment trigger/);
	});

	it('gets a comment, and says so when there is none', async () => {
		const [item] = await run({ operation: 'get', commentId: 'c1' });
		assert.equal(item.json.id, 'c1');
		assert.deepEqual(
			{ method: last().method, path: last().path, query: last().query },
			{ method: 'GET', path: '/api/external/comments/c1', query: { domainId: 'sc_0a' } },
		);
		await assert.rejects(run({ operation: 'get', commentId: 'missing' }), /Comment not found/);
	});

	it('handles every incoming item on its own', async () => {
		const shared = { resource: 'comment', operation: 'reply', projectId: 'sc_0a' };
		const [items] = await action.execute.call(
			context({
				parameters: [
					{ ...shared, commentId: 'c1', text: 'One' },
					{ ...shared, commentId: 'c2', text: 'Two' },
				],
				items: [{ json: {} }, { json: {} }],
			}),
		);
		assert.deepEqual(
			items.map((item) => [item.json.commentId, item.json.text, item.pairedItem.item]),
			[
				['c1', 'One', 0],
				['c2', 'Two', 1],
			],
		);
		assert.equal(seen.length, 2);
	});

	it('says what to do about a key that is wrong, not an automation key, or on a plan without integrations', async () => {
		const reply = { operation: 'reply', commentId: 'c1', text: 'x' };
		const withKey = (apiKey) => ({ credentials: { apiKey, baseUrl } });
		await assert.rejects(run(reply, withKey('nope')), /wrong or was revoked/);
		await assert.rejects(run(reply, withKey(OTHER_TOKEN)), /not an automation key/);
		await assert.rejects(run(reply, withKey(NO_PLAN_KEY)), /plan does not include integrations/);
	});

	it('carries on with the other items when the workflow is set to continue on a failed one', async () => {
		const [item] = await run({ operation: 'get', commentId: 'missing' }, { continueOnFail: true });
		assert.deepEqual(item, { json: { error: 'Comment not found' }, pairedItem: { item: 0 } });
	});

	it('fills the Project dropdown', async () => {
		assert.deepEqual(await action.methods.loadOptions.getProjects.call(context()), [
			{ name: 'Web', value: 'sc_0a', description: 'web.example.test' },
		]);
	});
});
