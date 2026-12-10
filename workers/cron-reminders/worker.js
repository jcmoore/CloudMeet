/**
 * Cron Worker for CloudMeet email reminders
 * Runs every 5 minutes and calls the main app's reminder endpoint
 */

export default {
	async scheduled(event, env) {
		if (!env.APP_URL || !env.CRON_SECRET) {
			console.error('Missing APP_URL or CRON_SECRET');
			return;
		}

		const url = `${env.APP_URL}/api/cron/send-reminders`;

		try {
			const response = await fetch(url, {
				headers: {
					Authorization: `Bearer ${env.CRON_SECRET}`
				}
			});
			const result = await response.json();
			console.log('Cron reminder result:', result);
		} catch (err) {
			console.error('Cron reminder failed:', err);
		}
	}
};
