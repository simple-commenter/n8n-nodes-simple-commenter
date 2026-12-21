import type {
	IDataObject,
	IExecuteFunctions,
	IHookFunctions,
	IHttpRequestMethods,
	IHttpRequestOptions,
	ILoadOptionsFunctions,
	INodePropertyOptions,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError } from 'n8n-workflow';

export const CREDENTIAL = 'simpleCommenterApi';

const DEFAULT_BASE_URL = 'https://www.simplecommenter.com';

const KEY_PLACE = 'Simple Commenter, under Integrations, Webhook, Automation key';

/** What a person can do about an answer the API refused with. */
function explain(status: number, body: IDataObject): { message: string; description?: string } {
	const said = typeof body.error === 'string' ? body.error : `Simple Commenter answered ${status}`;
	if (status === 401) {
		return {
			message: 'This automation key is wrong or was revoked',
			description: `Create a new key in ${KEY_PLACE}, and paste it into the credential.`,
		};
	}
	if (status === 403 && body.code === 'plan_required') {
		return { message: "This workspace's plan does not include integrations" };
	}
	if (status === 403) {
		return {
			message: 'This is not an automation key',
			description: `Create one in ${KEY_PLACE}.`,
		};
	}
	return { message: said };
}

/** One call to the external API with the automation key. Answers the JSON body, or throws what the API said. */
export async function simpleCommenterApiRequest(
	this: IExecuteFunctions | IHookFunctions | ILoadOptionsFunctions,
	method: IHttpRequestMethods,
	path: string,
	body?: IDataObject,
	qs?: IDataObject,
	itemIndex?: number,
): Promise<IDataObject> {
	const credentials = await this.getCredentials(CREDENTIAL);
	const baseUrl = String(credentials.baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, '');
	const options: IHttpRequestOptions = {
		method,
		url: `${baseUrl}/api/external${path}`,
		json: true,
		// The status is read here, so every refusal gets a message a person can act on.
		returnFullResponse: true,
		ignoreHttpStatusErrors: true,
	};
	if (body) options.body = body;
	if (qs) options.qs = qs;

	const response = (await this.helpers.httpRequestWithAuthentication.call(
		this,
		CREDENTIAL,
		options,
	)) as { statusCode: number; body: unknown };
	const answer = (
		response.body && typeof response.body === 'object' ? response.body : {}
	) as IDataObject;
	if (response.statusCode < 400) return answer;

	throw new NodeApiError(this.getNode(), answer as JsonObject, {
		...explain(response.statusCode, answer),
		httpCode: String(response.statusCode),
		itemIndex,
	});
}

/** The workspace's projects for a dropdown. The value is the public key, which every call takes. */
export async function loadProjects(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
	const { projects } = await simpleCommenterApiRequest.call(this, 'GET', '/hooks/projects');
	return ((projects as IDataObject[]) || []).map((project) => ({
		name: String(project.name || project.domain || project.id),
		value: String(project.id),
		description: String(project.domain || ''),
	}));
}
