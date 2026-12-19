const mongoose = require('mongoose');
const Notification = require('../models/Notification');
const Employee = require('../models/Employee');
const { exactNameRegex, isObjectId } = require('../utils/common');
const { employeeRoom } = require('./realtime');

function canQueryEmployees() {
  return mongoose.connection.readyState === 1 || Object.prototype.hasOwnProperty.call(Employee, 'findOne');
}

/**
 * Formats a Date in IST (Asia/Kolkata) for notification text.
 */
function formatIstDateTime(value) {
  if (!value) return '';
  const dt = value instanceof Date ? value : new Date(value);
  if (isNaN(dt.getTime())) return '';
  return dt.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

/**
 * Walks up the managerId / managerName chain of an employee and returns all managers / team leaders.
 */
async function findManagersForEmployee(employee) {
  if (!employee || !canQueryEmployees()) return [];
  const managers = [];
  const visited = new Set([employee.id].filter(Boolean));
  let managerId = employee.managerId || '';
  let managerName = employee.managerName || '';

  for (let depth = 0; depth < 10 && (managerId || managerName); depth += 1) {
    const refs = [];
    if (managerId) {
      refs.push({ id: managerId });
      if (isObjectId(managerId)) refs.push({ _id: managerId });
    }
    if (managerName) refs.push({ name: exactNameRegex(managerName) });
    if (!refs.length) break;

    const mgr = await Employee.findOne({ $or: refs })
      .select('id name phone role managerId managerName')
      .lean();
    if (!mgr || !mgr.id || visited.has(mgr.id)) break;
    visited.add(mgr.id);
    if ((mgr.role || '').toLowerCase() !== 'admin') {
      managers.push(mgr);
    }
    managerId = mgr.managerId || '';
    managerName = mgr.managerName || '';
  }

  return managers;
}

/**
 * Resolves the assigned caller record and their manager / team leader chain.
 */
async function resolveLeadRecipients(lead, fallbackUser) {
  const callerId = lead.assignedCallerId || (fallbackUser && fallbackUser.id) || '';
  let callerEmp = null;
  if (canQueryEmployees()) {
    if (callerId) {
      callerEmp = await Employee.findOne({ id: callerId })
        .select('id name phone role managerId managerName')
        .lean();
    }
    if (!callerEmp && lead.assignedCaller && lead.assignedCaller !== 'Unassigned') {
      callerEmp = await Employee.findOne({ name: exactNameRegex(lead.assignedCaller) })
        .select('id name phone role managerId managerName')
        .lean();
    }
  }

  const resolvedCallerId = (callerEmp && callerEmp.id) || callerId;
  const agentName = (callerEmp && callerEmp.name)
    || (lead.assignedCaller && lead.assignedCaller !== 'Unassigned' ? lead.assignedCaller : '')
    || (fallbackUser && fallbackUser.name)
    || 'Unassigned';
  const callerPhone = (callerEmp && callerEmp.phone) || (fallbackUser && fallbackUser.phone) || '';

  const managers = callerEmp ? await findManagersForEmployee(callerEmp) : [];
  if (canQueryEmployees() && lead.managerId && !managers.some((m) => m.id === lead.managerId) && lead.managerId !== resolvedCallerId) {
    const batchMgr = await Employee.findOne({ id: lead.managerId })
      .select('id name phone role managerId managerName')
      .lean();
    if (batchMgr && batchMgr.id && (batchMgr.role || '').toLowerCase() !== 'admin') {
      managers.push(batchMgr);
    }
  }

  return {
    callerEmp,
    callerId: resolvedCallerId,
    agentName,
    callerPhone,
    managers,
  };
}

function emitNotificationToRooms(io, rooms, notif, extraEvent = null) {
  if (!io || !notif) return;
  const payload = notif.toObject ? notif.toObject() : notif;
  for (const room of rooms) {
    if (extraEvent) io.to(room).emit(extraEvent, payload);
    io.to(room).emit('notificationCreated', payload);
  }
}

/**
 * Creates notifications for Admin, Team Leader(s), and Caller when a lead status or reminder
 * is updated, and emits real-time events through Socket.IO.
 */
async function sendLeadStatusChangeNotification({
  req,
  lead,
  oldStatus,
  newStatus,
  user,
  reminderUpdated = false,
}) {
  const statusChanged = Boolean(newStatus && oldStatus !== newStatus);
  if (!statusChanged && !reminderUpdated) return null;

  try {
    const { callerId, agentName, callerPhone, managers } = await resolveLeadRecipients(lead, user);
    const actorName = (user && user.name) || agentName;
    const actorRole = (user && user.role) || 'caller';

    const timeStr = new Date().toLocaleTimeString('en-US', { timeZone: 'Asia/Kolkata' });
    const leadDisplayName = lead.name || lead.phone || 'Lead';
    const effectiveStatus = newStatus || lead.status || 'new';
    const reminderDateStr = lead.reminderAt ? formatIstDateTime(lead.reminderAt) : '';
    const reasonText = (lead.reminderReason || lead.notes || '').trim();
    const reminderSuffix = reminderDateStr
      ? ` Reminder: ${reminderDateStr}${reasonText ? ` · Reason: ${reasonText}` : ''}.`
      : '';

    const io = req && req.app ? req.app.get('io') : null;

    // 1. Admin Notification (carries assigned Agent name)
    const adminNotifId = `notif_lead_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const adminTitle = statusChanged
      ? `Lead Status: ${effectiveStatus}`
      : `Reminder Set: ${leadDisplayName}`;
    const adminMessage = statusChanged
      ? `Agent ${agentName} changed "${leadDisplayName}" (${lead.phone || ''}) to "${effectiveStatus}".${reminderSuffix}`
      : `Agent ${agentName} set a reminder for "${leadDisplayName}" (${lead.phone || ''}) on ${reminderDateStr}${reasonText ? ` · Reason: ${reasonText}` : ''}.`;
    const adminNotif = await Notification.create({
      id: adminNotifId,
      recipientId: 'ADMIN',
      senderName: actorName,
      senderRole: actorRole,
      contactName: leadDisplayName,
      title: adminTitle,
      message: adminMessage,
      comment: statusChanged
        ? `Status changed from ${oldStatus || 'new'} to ${effectiveStatus} at ${timeStr} IST`
        : `Reminder scheduled for ${reminderDateStr}`,
      isRead: false,
    });
    emitNotificationToRooms(io, ['admin:global'], adminNotif, 'leadNotification');

    // 2. Team Leader / Manager Notifications (includes assigned Agent name)
    const managerNotifs = [];
    for (const mgr of managers) {
      if (!mgr.id || mgr.id === callerId) continue;
      const mgrNotifId = `notif_lead_tl_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
      const mgrNotif = await Notification.create({
        id: mgrNotifId,
        recipientId: mgr.id,
        recipientPhone: mgr.phone || '',
        recipientName: mgr.name || '',
        senderName: agentName,
        senderRole: 'caller',
        contactName: leadDisplayName,
        title: statusChanged
          ? `Lead Status: ${effectiveStatus} (${agentName})`
          : `Reminder Set: ${leadDisplayName} (${agentName})`,
        message: adminMessage,
        comment: statusChanged
          ? `Agent: ${agentName} · Status: ${effectiveStatus}`
          : `Agent: ${agentName} · Reminder: ${reminderDateStr}`,
        isRead: false,
      });
      managerNotifs.push(mgrNotif);
      emitNotificationToRooms(io, [employeeRoom(mgr.id)], mgrNotif, 'leadNotification');
    }

    // 3. Caller Notification
    let callerNotif = null;
    if (callerId) {
      const callerNotifId = `notif_lead_caller_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
      const callerMessage = statusChanged
        ? `Client "${leadDisplayName}" status updated to "${effectiveStatus}".${reminderSuffix}`
        : `Reminder set for "${leadDisplayName}" on ${reminderDateStr}${reasonText ? ` · Reason: ${reasonText}` : ''}.`;
      callerNotif = await Notification.create({
        id: callerNotifId,
        recipientId: callerId,
        recipientPhone: callerPhone,
        recipientName: agentName,
        senderName: actorName,
        senderRole: actorRole,
        contactName: leadDisplayName,
        title: statusChanged
          ? `Lead Updated: ${leadDisplayName}`
          : `Reminder Set: ${leadDisplayName}`,
        message: callerMessage,
        comment: reminderDateStr ? `Reminder: ${reminderDateStr}` : `Status: ${effectiveStatus}`,
        isRead: false,
      });
      emitNotificationToRooms(io, [employeeRoom(callerId)], callerNotif, 'leadNotification');
    }

    return { adminNotif, managerNotifs, callerNotif };
  } catch (err) {
    console.error(`[lead-notification] error creating lead change notification: ${err.message}`);
    return null;
  }
}

module.exports = {
  sendLeadStatusChangeNotification,
  resolveLeadRecipients,
  findManagersForEmployee,
  formatIstDateTime,
  emitNotificationToRooms,
};
