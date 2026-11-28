import type {
	IAuthenticateGeneric,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';
import { BASE_URL, DEFAULT_HEADERS } from '../nodes/Bordfeed/shared/constants';

export class BordfeedApi implements ICredentialType {
	name = 'bordfeedApi';

	displayName = 'Bordfeed API';

	icon = {
		light: 'file:../nodes/Bordfeed/bordfeed.svg',
		dark: 'file:../nodes/Bordfeed/bordfeed.dark.svg',
	} as const;

	documentationUrl = 'https://bordfeed.com/docs';

	properties: INodeProperties[] = [
		{
			displayName: 'Create a Bordfeed account at <a href="https://bordfeed.com/?utm_source=n8n">bordfeed.com</a>, then create an API key in the dashboard.',
			name: 'signupNotice',
			type: 'notice',
			default: '',
		},
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			required: true,
			default: '',
			description: 'Create a key in the Bordfeed dashboard under API Keys. Starts with bf_live_.',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.apiKey}}',
			},
		},
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL: BASE_URL,
			url: '/billing/balance',
			method: 'GET',
			headers: { ...DEFAULT_HEADERS },
		},
	};
}
