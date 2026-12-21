import type {
	IDataObject,
	IExecuteFunctions,
	ILoadOptionsFunctions,
	INodeExecutionData,
	INodeProperties,
	INodePropertyOptions,
	INodeType,
	INodeTypeDescription,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';

import { CREDENTIAL, loadProjects, simpleCommenterApiRequest } from './GenericFunctions';

const show = (...operation: string[]) => ({ show: { resource: ['comment'], operation } });

// The priorities the dashboard shows.
const priority: INodeProperties = {
	displayName: 'Priority',
	name: 'priority',
	type: 'options',
	options: [
		{ name: 'Low', value: 'low' },
		{ name: 'Normal', value: 'normal' },
		{ name: 'High', value: 'high' },
	],
	default: 'normal',
};

/** Only the fields that were filled in, so an empty one never overwrites anything. */
function filled(fields: IDataObject, names: string[]): IDataObject {
	const out: IDataObject = {};
	for (const name of names) if (fields[name]) out[name] = fields[name];
	return out;
}

export class SimpleCommenter implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Simple Commenter',
		name: 'simpleCommenter',
		icon: { light: 'file:simpleCommenter.svg', dark: 'file:simpleCommenter.dark.svg' },
		group: ['output'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Reply to, update, create and read website feedback in Simple Commenter',
		defaults: {
			name: 'Simple Commenter',
		},
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		usableAsTool: true,
		credentials: [
			{
				name: CREDENTIAL,
				required: true,
			},
		],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [{ name: 'Comment', value: 'comment' }],
				default: 'comment',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['comment'] } },
				options: [
					{
						name: 'Create',
						value: 'create',
						description:
							'Add a comment to a project. This starts the New Comment trigger, so do not use it in a workflow that trigger starts.',
						action: 'Create comment',
					},
					{
						name: 'Get',
						value: 'get',
						description: 'Read a comment with its replies',
						action: 'Get comment',
					},
					{
						name: 'Reply',
						value: 'reply',
						description: 'Add a reply to a comment',
						action: 'Reply to comment',
					},
					{
						name: 'Update',
						value: 'update',
						description: 'Change the status, the priority or both of a comment',
						action: 'Update comment',
					},
				],
				default: 'reply',
			},
			{
				displayName:
					'A comment created here starts the New Comment trigger. Do not use this operation in a workflow that trigger starts, or the workflow runs in a loop.',
				name: 'createNotice',
				type: 'notice',
				default: '',
				displayOptions: show('create'),
			},
			{
				displayName: 'Project Name or ID',
				name: 'projectId',
				type: 'options',
				typeOptions: {
					loadOptionsMethod: 'getProjects',
				},
				required: true,
				default: '',
				displayOptions: show('create', 'get', 'reply', 'update'),
				description:
					'After a Simple Commenter Trigger, map its publicKey. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
			},
			{
				displayName: 'Comment ID',
				name: 'commentId',
				type: 'string',
				required: true,
				default: '',
				displayOptions: show('get', 'reply', 'update'),
				description: 'The commentId from a Simple Commenter Trigger',
			},
			{
				displayName: 'Reply',
				name: 'text',
				type: 'string',
				typeOptions: { rows: 4 },
				required: true,
				default: '',
				displayOptions: show('reply'),
				description: 'The person who left the comment is notified as for any reply',
			},
			{
				displayName: 'Additional Fields',
				name: 'additionalFields',
				type: 'collection',
				placeholder: 'Add Field',
				default: {},
				displayOptions: show('reply'),
				options: [
					{
						displayName: 'Reply As',
						name: 'name',
						type: 'string',
						default: '',
						placeholder: 'e.g. Support team',
						description: 'The name shown on the reply',
					},
				],
			},
			{
				displayName: 'Update Fields',
				name: 'updateFields',
				type: 'collection',
				placeholder: 'Add Field',
				default: {},
				displayOptions: show('update'),
				options: [
					priority,
					{
						displayName: 'Status',
						name: 'status',
						type: 'string',
						default: '',
						placeholder: 'e.g. done',
						description:
							'Use todo, review, done, or the key of a status your project uses, such as in_progress',
					},
				],
			},
			{
				displayName: 'Comment',
				name: 'text',
				type: 'string',
				typeOptions: { rows: 4 },
				required: true,
				default: '',
				displayOptions: show('create'),
			},
			{
				displayName: 'Additional Fields',
				name: 'additionalFields',
				type: 'collection',
				placeholder: 'Add Field',
				default: {},
				displayOptions: show('create'),
				options: [
					{
						displayName: 'Page Path',
						name: 'page',
						type: 'string',
						default: '',
						placeholder: 'e.g. /pricing',
						description: 'The page the comment is about. Empty means the home page.',
					},
					priority,
					{
						displayName: 'Title',
						name: 'title',
						type: 'string',
						default: '',
					},
				],
			},
		],
	};

	methods = {
		loadOptions: {
			async getProjects(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				return await loadProjects.call(this);
			},
		},
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		for (let i = 0; i < items.length; i++) {
			try {
				const operation = this.getNodeParameter('operation', i) as string;
				const domainId = this.getNodeParameter('projectId', i) as string;
				let json: IDataObject;

				if (operation === 'create') {
					const fields = this.getNodeParameter('additionalFields', i, {}) as IDataObject;
					const body = {
						domainId,
						text: this.getNodeParameter('text', i) as string,
						...filled(fields, ['page', 'title', 'priority']),
					};
					const answer = await simpleCommenterApiRequest.call(
						this,
						'POST',
						'/comments/create',
						body,
						undefined,
						i,
					);
					json = answer.comment as IDataObject;
				} else if (operation === 'get') {
					const commentId = this.getNodeParameter('commentId', i) as string;
					const answer = await simpleCommenterApiRequest.call(
						this,
						'GET',
						`/comments/${encodeURIComponent(commentId)}`,
						undefined,
						{ domainId },
						i,
					);
					json = answer.comment as IDataObject;
				} else if (operation === 'reply') {
					const commentId = this.getNodeParameter('commentId', i) as string;
					const fields = this.getNodeParameter('additionalFields', i, {}) as IDataObject;
					const body = {
						domainId,
						commentId,
						text: this.getNodeParameter('text', i) as string,
						...filled(fields, ['name']),
					};
					const answer = await simpleCommenterApiRequest.call(
						this,
						'POST',
						'/comments/reply',
						body,
						undefined,
						i,
					);
					json = { ...(answer.reply as IDataObject), commentId };
				} else if (operation === 'update') {
					const commentId = this.getNodeParameter('commentId', i) as string;
					const changes = filled(this.getNodeParameter('updateFields', i, {}) as IDataObject, [
						'status',
						'priority',
					]);
					if (!Object.keys(changes).length) {
						throw new NodeOperationError(this.getNode(), 'Set a status, a priority or both', {
							itemIndex: i,
						});
					}
					const answer = await simpleCommenterApiRequest.call(
						this,
						'POST',
						'/comments/update',
						{ domainId, commentId, ...changes },
						undefined,
						i,
					);
					json = answer.comment as IDataObject;
				} else {
					throw new NodeOperationError(this.getNode(), `Unknown operation: ${operation}`, {
						itemIndex: i,
					});
				}

				returnData.push({ json, pairedItem: { item: i } });
			} catch (error) {
				if (this.continueOnFail()) {
					returnData.push({ json: { error: (error as Error).message }, pairedItem: { item: i } });
					continue;
				}
				// Both hand back the original when it already is one, as the request helper's are.
				if (error instanceof NodeApiError) {
					throw new NodeApiError(this.getNode(), error as unknown as JsonObject, { itemIndex: i });
				}
				throw new NodeOperationError(this.getNode(), error as Error, { itemIndex: i });
			}
		}

		return [returnData];
	}
}
