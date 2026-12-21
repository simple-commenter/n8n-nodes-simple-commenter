import type {
	IAuthenticateGeneric,
	ICredentialTestRequest,
	ICredentialType,
	Icon,
	INodeProperties,
} from 'n8n-workflow';

export class SimpleCommenterApi implements ICredentialType {
	name = 'simpleCommenterApi';

	displayName = 'Simple Commenter API';

	icon: Icon = {
		light: 'file:../nodes/SimpleCommenter/simpleCommenter.svg',
		dark: 'file:../nodes/SimpleCommenter/simpleCommenter.dark.svg',
	};

	documentationUrl = 'https://www.simplecommenter.com/docs/integrations/automation#create-a-key';

	properties: INodeProperties[] = [
		{
			displayName: 'Automation Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			required: true,
			default: '',
			description:
				'In Simple Commenter, open a project and go to Settings, Integrations, Webhook. Under Automation key, click Create key and paste it here.',
		},
		{
			displayName: 'Base URL',
			name: 'baseUrl',
			type: 'string',
			default: 'https://www.simplecommenter.com',
			description: 'Change this only if your Simple Commenter dashboard runs on another address',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				'X-Integration-Token': '={{$credentials.apiKey}}',
			},
		},
	};

	// Lists the key's hooks: only a working automation key gets an answer.
	test: ICredentialTestRequest = {
		request: {
			baseURL: '={{$credentials.baseUrl.replace(/\\/+$/, "")}}',
			url: '/api/external/hooks',
			method: 'GET',
		},
	};
}
