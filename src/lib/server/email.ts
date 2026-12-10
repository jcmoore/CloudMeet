/**
 * Email service - re-exports from modular email module
 *
 * This file maintains backward compatibility by re-exporting from the new
 * modular email structure in src/lib/server/email/
 */

export {
	// Types
	type BookingEmailData,
	type RescheduleEmailData,
	type RescheduleProposalEmailData,
	type EmailTemplate,
	type EmailTemplateType,
	type EmailConfig,
	// Formatters
	createEmailFormatters,
	replaceSubjectVariables,
	htmlToPlainText,
	// Config helpers
	isEmailConfigured,
	resolveEmailConfig,
	// Template generators
	generateBookingEmail,
	generateBookingEmailText,
	generateCancellationEmail,
	generateAdminCancellationEmail,
	generateRescheduleEmail,
	generateRescheduleProposalEmail,
	generateAdminRescheduleEmail,
	generateReminderEmail,
	getDefaultReminderSubject,
	generateAdminNotificationEmail,
	// Send functions
	sendTransactionalEmail,
	sendBookingEmail,
	sendCancellationEmail,
	sendRescheduleEmail,
	sendRescheduleProposalEmail,
	sendReminderEmail,
	sendAdminNotificationEmail,
	sendAdminCancellationNotification,
	sendAdminRescheduleNotification,
	// Database functions
	getEmailTemplates,
	isEmailEnabled
} from './email/index';
