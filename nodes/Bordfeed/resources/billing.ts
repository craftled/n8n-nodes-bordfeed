import type { INodeProperties } from 'n8n-workflow';
import { checkError, unwrapData } from '../shared/hooks';

const showOnlyForBilling = {
	resource: ['billing'],
};

export const billingDescription: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: {
			show: showOnlyForBilling,
		},
		options: [
			{
				name: 'Get Balance',
				value: 'getBalance',
				action: 'Get balance',
				description: 'Retrieve the current credit balance',
				routing: {
					request: {
						method: 'GET',
						url: '/billing/balance',
					},
					output: {
						postReceive: [checkError, unwrapData],
					},
				},
			},
		],
		default: 'getBalance',
	},
];
