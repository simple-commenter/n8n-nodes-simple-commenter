import type {
	IDataObject,
	IHookFunctions,
	ILoadOptionsFunctions,
	INodePropertyOptions,
	INodeType,
	INodeTypeDescription,
	IWebhookFunctions,
	IWebhookResponseData,
} from 'n8n-workflow';
import { NodeConnectionTypes } from 'n8n-workflow';

import { CREDENTIAL, loadProjects, simpleCommenterApiRequest } from './GenericFunctions';

export class SimpleCommenterTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Simple Commenter Trigger',
		name: 'simpleCommenterTrigger',
		icon: { light: 'file:simpleCommenter.svg', dark: 'file:simpleCommenter.dark.svg' },
		group: ['trigger'],
		version: 1,
		subtitle: '={{$parameter["event"]}}',
		description: 'Starts the workflow when website feedback arrives or changes in Simple Commenter',
		defaults: {
			name: 'Simple Commenter Trigger',
		},
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: CREDENTIAL,
				required: true,
			},
		],
		webhooks: [
			{
				name: 'default',
				httpMethod: 'POST',
				responseMode: 'onReceived',
				path: 'webhook',
			},
		],
		properties: [
			{
				displayName: 'Event',
				name: 'event',
				type: 'options',
				noDataExpression: true,
				required: true,
				default: 'comment',
				options: [
					{
						name: 'New Comment',
						value: 'comment',
						description: 'Someone left new feedback',
					},
					{
						name: 'New Reply',
						value: 'reply',
						description: 'Someone replied to a comment',
					},
					{
						name: 'Status or Priority Changed',
						value: 'status_update',
						description: "A comment's status or priority changed",
					},
					{
						name: 'Dev Brief Ready',
						value: 'brief_ready',
						description:
							'The AI dev brief of a comment was written, a few seconds after the comment',
					},
				],
			},
			{
				displayName: 'Filters',
				name: 'filters',
				type: 'collection',
				placeholder: 'Add Filter',
				default: {},
				options: [
					{
						displayName: 'Project Name or ID',
						name: 'projectId',
						type: 'options',
						typeOptions: {
							loadOptionsMethod: 'getProjects',
						},
						default: '',
						description:
							'Without this filter the workflow starts on every project. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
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

	// Simple Commenter sends the event to this node's own address, so nobody adds a webhook by hand.
	webhookMethods = {
		default: {
			async checkExists(this: IHookFunctions): Promise<boolean> {
				const url = this.getNodeWebhookUrl('default');
				const event = this.getNodeParameter('event') as string;
				const staticData = this.getWorkflowStaticData('node');
				const { hooks } = await simpleCommenterApiRequest.call(this, 'GET', '/hooks');
				const hook = ((hooks as IDataObject[]) || []).find(
					(entry) => entry.url === url && entry.event === event,
				);
				if (!hook) {
					delete staticData.hookId;
					return false;
				}
				staticData.hookId = hook.id;
				return true;
			},

			async create(this: IHookFunctions): Promise<boolean> {
				const { projectId } = this.getNodeParameter('filters', {}) as IDataObject;
				const hook = await simpleCommenterApiRequest.call(this, 'POST', '/hooks', {
					url: this.getNodeWebhookUrl('default'),
					event: this.getNodeParameter('event') as string,
					...(projectId ? { projectId } : {}),
				});
				this.getWorkflowStaticData('node').hookId = hook.id;
				return true;
			},

			async delete(this: IHookFunctions): Promise<boolean> {
				const staticData = this.getWorkflowStaticData('node');
				if (staticData.hookId) {
					await simpleCommenterApiRequest.call(
						this,
						'DELETE',
						`/hooks/${encodeURIComponent(String(staticData.hookId))}`,
					);
					delete staticData.hookId;
				}
				return true;
			},
		},
	};

	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		return { workflowData: [this.helpers.returnJsonArray(this.getBodyData())] };
	}
}
