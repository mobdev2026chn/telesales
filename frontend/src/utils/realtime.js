import { io } from 'socket.io-client';
import { demoUpserted } from '../redux/slices/demosSlice';
import { employeePresenceChanged as dashboardPresenceChanged } from '../redux/slices/dashboardSlice';
import { leadRemoved, leadUpserted } from '../redux/slices/leadsSlice';
import { notificationAdded } from '../redux/slices/notificationsSlice';
import { recordingUpserted } from '../redux/slices/recordingsSlice';
import { employeePresenceChanged, employeeTypeReassigned, employeeTypesLoaded } from '../redux/slices/usersSlice';
import { setDashTypeFilter } from '../redux/slices/dashboardSlice';
import { setLbTypeFilter } from '../redux/slices/leaderboardSlice';
import { setPhTypeFilter } from '../redux/slices/phoneHealthSlice';
import { recTypeChanged } from '../redux/slices/recordingsSlice';
import { employeePresenceChanged as userDetailPresenceChanged } from '../redux/slices/userDetailSlice';
import store from '../redux/store';
import { mapDemo, mapLead, mapRecording } from './mappers';
import { syncWithBackend } from './actions/syncActions';
import { fetchDashboard } from './actions/statsActions';
import { fetchNotifications } from './actions/notificationActions';
import { notify } from './notify';

let socket = null;
let activeToken = '';

function socketUrl() {
  const configured = import.meta.env.VITE_SOCKET_URL;
  if (configured) return configured.replace(/\/+$/, '');
  const apiBase = import.meta.env.VITE_API_BASE || '';
  if (/^https?:\/\//i.test(apiBase)) return new URL(apiBase).origin;
  return window.location.origin;
}

function handleDemo(payload) {
  if (!payload || !payload.demo) return;
  const demo = mapDemo(payload.demo);
  if (demo.id) store.dispatch(demoUpserted(demo));
}

function handleLead(payload) {
  const lead = payload && (payload.lead || payload);
  const mapped = mapLead(lead || {});
  if (mapped.id) store.dispatch(leadUpserted(mapped));
  fetchDashboard();
}

function handlePresence(payload, online) {
  if (!payload || !payload.userId) return;
  const presence = {
    id: String(payload.userId),
    online,
    ...(payload.lastLoginAt !== undefined ? { lastLoginAt: payload.lastLoginAt } : {}),
    ...(payload.lastSeenAt !== undefined ? { lastSeenAt: payload.lastSeenAt } : {}),
    ...(payload.loggedOutAt !== undefined ? { loggedOutAt: payload.loggedOutAt } : {}),
  };
  store.dispatch(employeePresenceChanged(presence));
  store.dispatch(dashboardPresenceChanged(presence));
  store.dispatch(userDetailPresenceChanged(presence));
}

function syncWhenIdle(client, attempts = 0) {
  if (socket !== client || !client.connected) return;
  if (store.getState().ui.syncing) {
    if (attempts >= 120) {
      console.error('[socket] REST resync deferred because another sync did not finish');
      return;
    }
    window.setTimeout(() => syncWhenIdle(client, attempts + 1), 300);
    return;
  }
  syncWithBackend({ background: true });
}

function registerEvents(client) {
  client.on('demoCreated', handleDemo);
  client.on('demoUpdated', handleDemo);
  client.on('leadCreated', handleLead);
  client.on('leadUpdated', handleLead);
  client.on('leadDeleted', (payload) => {
    if (payload && (payload.id || payload.leadId)) {
      store.dispatch(leadRemoved(String(payload.id || payload.leadId)));
      fetchDashboard();
    }
  });
  client.on('callStatusUpdated', (payload) => {
    if (payload && payload.lead) {
      const mapped = mapLead(payload.lead);
      if (mapped.id) store.dispatch(leadUpserted(mapped));
    }
    else if (payload && payload.leadId) {
      const state = store.getState();
      const current = state.leads.list.find((lead) => lead.id === String(payload.leadId));
      if (current) store.dispatch(leadUpserted({ ...current, status: payload.status }));
      fetchDashboard();
    }
  });
  client.on('employeeOnline', (payload) => handlePresence(payload, true));
  client.on('employeeOffline', (payload) => handlePresence(payload, false));
  client.on('employeeTypesUpdated', (payload) => {
    if (payload && Array.isArray(payload.types)) store.dispatch(employeeTypesLoaded(payload.types));
    if (payload && payload.deleted) {
      store.dispatch(employeeTypeReassigned(payload.deleted));
      const s = store.getState();
      if (s.dashboard.typeFilter === payload.deleted) store.dispatch(setDashTypeFilter('ALL'));
      if (s.leaderboard.typeFilter === payload.deleted) store.dispatch(setLbTypeFilter('ALL'));
      if (s.phoneHealth.typeFilter === payload.deleted) store.dispatch(setPhTypeFilter('ALL'));
      if (s.recordings.typeFilter === payload.deleted) store.dispatch(recTypeChanged('ALL'));
    }
  });
  client.on('dashboardUpdated', () => {
    syncWhenIdle(client);
  });
  client.on('recordingUploaded', (payload) => {
    if (!payload || !payload.recording) return;
    const recording = mapRecording(payload.recording);
    if (recording.id) store.dispatch(recordingUpserted(recording));
  });
  client.on('callerAutoRecordAlert', (payload) => {
    if (!payload) return;
    const senderRole = String(payload.senderRole || 'caller').replaceAll('_', ' ').toUpperCase();
    const caller = `${senderRole} ${payload.callerName ? String(payload.callerName).toUpperCase() : ''}`.trim();
    const phone = payload.callerPhone ? ` (${payload.callerPhone})` : '';
    if (payload.autoRecordEnabled === false) {
      notify(`⚠️ ALERT: ${caller}${phone} TURNED OFF AUTO-RECORD!`);

      // Immediately insert into the Notifications store
      store.dispatch(notificationAdded({
        id: `alert_off_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        recipientId: 'ADMIN',
        senderName: payload.callerName || 'Caller',
        senderRole,
        title: 'Auto-Record Turned OFF',
        message: `${payload.callerName || 'Caller'}${phone} has turned OFF auto call recording on their device.`,
        comment: `Disabled at ${new Date(payload.timestamp || Date.now()).toLocaleTimeString('en-US', { timeZone: 'Asia/Kolkata' })} IST`,
        createdAt: payload.timestamp || new Date().toISOString(),
        isRead: false,
      }));
    } else {
      notify(`✓ ${caller}${phone} RE-ENABLED AUTO-RECORD`);

      // Immediately insert into the Notifications store
      store.dispatch(notificationAdded({
        id: `alert_on_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        recipientId: 'ADMIN',
        senderName: payload.callerName || 'Caller',
        senderRole,
        title: 'Auto-Record Turned ON',
        message: `${payload.callerName || 'Caller'}${phone} has turned ON auto call recording on their device.`,
        comment: `Enabled at ${new Date(payload.timestamp || Date.now()).toLocaleTimeString('en-US', { timeZone: 'Asia/Kolkata' })} IST`,
        createdAt: payload.timestamp || new Date().toISOString(),
        isRead: false,
      }));
    }
    fetchDashboard();
    fetchNotifications();
  });
  client.on('callerInactivityAlert', (payload) => {
    if (!payload) return;
    const caller = payload.callerName ? String(payload.callerName).toUpperCase() : 'CALLER';
    const phone = payload.callerPhone ? ` (${payload.callerPhone})` : '';
    const mins = payload.inactiveMinutes || 15;
    notify(`⚠️ INACTIVITY ALERT: ${caller}${phone} INACTIVE FOR ${mins}+ MINS!`);
    if (payload.notification) {
      store.dispatch(notificationAdded(payload.notification));
    }
    fetchNotifications();
    fetchDashboard();
  });
  client.on('leadNotification', (payload) => {
    if (!payload) return;
    notify(`📋 LEAD UPDATE: ${payload.message || 'Status changed'}`);
    store.dispatch(notificationAdded(payload));
    fetchNotifications();
    fetchDashboard();
  });
  client.on('leadReminder', (payload) => {
    if (!payload) return;
    notify(`⏰ REMINDER: ${payload.message || payload.title || 'Follow-up due'}`);
    store.dispatch(notificationAdded(payload));
    fetchNotifications();
  });
  client.on('notificationCreated', (payload) => {
    if (!payload) return;
    store.dispatch(notificationAdded(payload));
    fetchNotifications();
  });
  client.on('notification', (payload) => {
    if (!payload) return;
    store.dispatch(notificationAdded(payload));
    fetchNotifications();
  });
}

export function connectRealtime(token) {
  if (!token) return null;
  if (socket && activeToken === token) return socket;
  disconnectRealtime();

  activeToken = token;
  socket = io(socketUrl(), {
    path: '/socket.io',
    auth: { token },
    reconnection: true,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 10000,
  });
  registerEvents(socket);

  let connectedBefore = false;
  socket.on('connect', () => {
    if (connectedBefore) syncWhenIdle(socket);
    connectedBefore = true;
  });
  socket.on('connect_error', (err) => {
    console.error(`[socket] connection failed: ${err.message}`);
  });
  return socket;
}

export function disconnectRealtime() {
  if (socket) {
    socket.removeAllListeners();
    socket.disconnect();
    socket = null;
  }
  activeToken = '';
}
