const Lead = require('../models/Lead');
const Notification = require('../models/Notification');
const { employeeRoom } = require('./realtime');
const {
  resolveLeadRecipients,
  formatIstDateTime,
  emitNotificationToRooms,
} = require('./leadNotifications');

/**
 * Finds leads whose reminderAt <= now and reminderNotifiedAt is null, atomically marks them
 * notified, and dispatches reminder notifications to:
 *  - the assigned Caller (with client name, date, reason)
 *  - the Caller's Team Leader(s) / Manager(s) (with assigned Agent name, client name, date, reason)
 *  - ADMIN (with Agent name, client name, date, reason)
 */
async function checkDueLeadReminders(io, now = new Date()) {
  try {
    const dueLeads = await Lead.find({
      reminderAt: { $ne: null, $lte: now },
      reminderNotifiedAt: null,
    }).lean();

    const dispatched = [];
    for (const candidate of dueLeads) {
      // Atomic claim so concurrent workers / instances never double-send the same reminder
      const lead = await Lead.findOneAndUpdate(
        {
          _id: candidate._id,
          reminderNotifiedAt: null,
          reminderAt: candidate.reminderAt,
        },
        { $set: { reminderNotifiedAt: now } },
        { new: true },
      ).lean();
      if (!lead) continue;

      const leadId = lead.id || String(lead._id);
      const clientName = lead.name || lead.phone || 'Client';
      const phone = lead.phone || '';
      const dateStr = formatIstDateTime(lead.reminderAt);
      const reason = (lead.reminderReason || lead.notes || '').trim() || `Follow up (${lead.status || 'new'})`;

      const fallbackUser = lead.reminderSetById
        ? { id: lead.reminderSetById, name: lead.reminderSetByName || 'Agent' }
        : null;
      const { callerId, agentName, callerPhone, managers } = await resolveLeadRecipients(lead, fallbackUser);

      const callerMessage = `Client: ${clientName}${phone ? ` (${phone})` : ''} · Date: ${dateStr} · Reason: ${reason}`;
      const leaderMessage = `Agent: ${agentName} · Client: ${clientName}${phone ? ` (${phone})` : ''} · Date: ${dateStr} · Reason: ${reason}`;

      // 1. Caller notification
      let callerNotif = null;
      if (callerId) {
        callerNotif = await Notification.create({
          id: `notif_rem_caller_${leadId}_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          recipientId: callerId,
          recipientPhone: callerPhone,
          recipientName: agentName,
          senderName: 'Reminder',
          senderRole: 'system',
          contactName: clientName,
          title: `Reminder: ${clientName}`,
          message: callerMessage,
          comment: `Status: ${lead.status || 'new'} · Date: ${dateStr}`,
          isRead: false,
        });
        emitNotificationToRooms(io, [employeeRoom(callerId)], callerNotif, 'leadReminder');
      }

      // 2. Team Leader / Manager notifications (includes assigned Agent name)
      const managerNotifs = [];
      for (const mgr of managers) {
        if (!mgr.id || mgr.id === callerId) continue;
        const mgrNotif = await Notification.create({
          id: `notif_rem_tl_${leadId}_${mgr.id}_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          recipientId: mgr.id,
          recipientPhone: mgr.phone || '',
          recipientName: mgr.name || '',
          senderName: agentName,
          senderRole: 'caller',
          contactName: clientName,
          title: `Reminder: ${clientName} (${agentName})`,
          message: leaderMessage,
          comment: `Agent: ${agentName} · Status: ${lead.status || 'new'}`,
          isRead: false,
        });
        managerNotifs.push(mgrNotif);
        emitNotificationToRooms(io, [employeeRoom(mgr.id)], mgrNotif, 'leadReminder');
      }

      // 3. Admin notification (includes assigned Agent name)
      const adminNotif = await Notification.create({
        id: `notif_rem_admin_${leadId}_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        recipientId: 'ADMIN',
        senderName: agentName,
        senderRole: 'caller',
        contactName: clientName,
        title: `Reminder: ${clientName} (${agentName})`,
        message: leaderMessage,
        comment: `Agent: ${agentName} · Status: ${lead.status || 'new'}`,
        isRead: false,
      });
      emitNotificationToRooms(io, ['admin:global'], adminNotif, 'leadReminder');

      dispatched.push({ leadId, callerNotif, managerNotifs, adminNotif });
      console.info(`[lead-reminder] sent leadId=${leadId} client=${clientName} agent=${agentName} leaders=${managerNotifs.length}`);
    }

    return dispatched;
  } catch (err) {
    console.error(`[lead-reminder] check failed: ${err.message}`);
    return [];
  }
}

let reminderInterval = null;

function startLeadReminderChecker(io, intervalMs = 30000) {
  if (reminderInterval) clearInterval(reminderInterval);
  const initialTimeout = setTimeout(() => {
    checkDueLeadReminders(io);
  }, 5000);
  reminderInterval = setInterval(() => {
    checkDueLeadReminders(io);
  }, intervalMs);
  return { reminderInterval, initialTimeout };
}

function stopLeadReminderChecker() {
  if (reminderInterval) {
    clearInterval(reminderInterval);
    reminderInterval = null;
  }
}

module.exports = {
  checkDueLeadReminders,
  startLeadReminderChecker,
  stopLeadReminderChecker,
};
