const test = require('node:test');
const assert = require('node:assert');
const Lead = require('../src/models/Lead');
const Employee = require('../src/models/Employee');
const Notification = require('../src/models/Notification');
const { sendLeadStatusChangeNotification } = require('../src/services/leadNotifications');
const { checkDueLeadReminders } = require('../src/services/leadReminders');

test('Lead model stores reminderAt and reminderReason fields', () => {
  const reminderAt = new Date('2026-12-20T05:00:00.000Z');
  const lead = new Lead({
    name: 'Sivakumar A',
    phone: '9944446953',
    status: 'followUp',
    reminderAt,
    reminderReason: 'Send revised quote',
  });
  const err = lead.validateSync();
  assert.strictEqual(err, undefined);
  assert.strictEqual(lead.reminderAt.toISOString(), reminderAt.toISOString());
  assert.strictEqual(lead.reminderReason, 'Send revised quote');
});

test('sendLeadStatusChangeNotification notifies Admin, Team Leader (with Agent name), and Caller', async () => {
  const origEmpFindOne = Employee.findOne;
  const origNotifCreate = Notification.create;

  const employees = new Map([
    ['caller_1', { id: 'caller_1', name: 'Kabilan', phone: '8637629228', role: 'caller', managerId: 'tl_1', managerName: 'Praveen' }],
    ['tl_1', { id: 'tl_1', name: 'Praveen', phone: '7845725200', role: 'team_leader', managerId: 'admin_1', managerName: 'Admin' }],
    ['admin_1', { id: 'admin_1', name: 'Admin', phone: '9825000000', role: 'admin', managerId: '', managerName: '' }],
  ]);

  Employee.findOne = (query) => ({
    select: () => ({
      lean: async () => {
        if (query && query.id) return employees.get(query.id) || null;
        if (query && Array.isArray(query.$or)) {
          for (const clause of query.$or) {
            if (clause.id && employees.has(clause.id)) return employees.get(clause.id);
          }
        }
        return null;
      },
    }),
  });

  const created = [];
  Notification.create = async (doc) => {
    created.push(doc);
    return doc;
  };

  const emitted = [];
  const fakeIo = {
    to: (room) => ({
      emit: (event, payload) => emitted.push({ room, event, payload }),
    }),
  };
  const req = { app: { get: (k) => (k === 'io' ? fakeIo : null) } };

  try {
    const res = await sendLeadStatusChangeNotification({
      req,
      lead: {
        id: 'lead_1',
        name: 'Sivakumar A',
        phone: '+919944446953',
        status: 'followUp',
        assignedCallerId: 'caller_1',
        assignedCaller: 'Kabilan',
        reminderAt: new Date('2026-12-20T05:00:00.000Z'),
        reminderReason: 'Call back with pricing',
      },
      oldStatus: 'new',
      newStatus: 'followUp',
      user: { id: 'caller_1', name: 'Kabilan', phone: '8637629228', role: 'caller' },
      reminderUpdated: true,
    });

    assert.ok(res);
    assert.strictEqual(created.length, 3);

    const tlNotif = created.find((n) => n.recipientId === 'tl_1');
    assert.ok(tlNotif, 'Team Leader notification should be created');
    assert.ok(tlNotif.title.includes('Kabilan'), 'Team Leader title should include agent name');
    assert.ok(tlNotif.message.includes('Kabilan'), 'Team Leader message should include agent name');
    assert.ok(tlNotif.message.includes('Sivakumar A'), 'Team Leader message should include client name');
    assert.ok(tlNotif.message.includes('Call back with pricing'), 'Team Leader message should include reason');

    assert.ok(emitted.some((e) => e.room === 'employee:tl_1' && e.event === 'notificationCreated'));
    assert.ok(emitted.some((e) => e.room === 'employee:caller_1' && e.event === 'notificationCreated'));
  } finally {
    Employee.findOne = origEmpFindOne;
    Notification.create = origNotifCreate;
  }
});

test('checkDueLeadReminders sends due reminder with client, date, reason, and agent name to Caller & Team Leader', async () => {
  const origLeadFind = Lead.find;
  const origLeadFindOneAndUpdate = Lead.findOneAndUpdate;
  const origEmpFindOne = Employee.findOne;
  const origNotifCreate = Notification.create;

  const dueAt = new Date('2026-12-18T11:00:00.000Z');
  const dueLead = {
    _id: 'mongo_lead_1',
    id: 'lead_due_1',
    name: 'Sivakumar A',
    phone: '+919944446953',
    status: 'followUp',
    assignedCallerId: 'caller_1',
    assignedCaller: 'Kabilan',
    reminderAt: dueAt,
    reminderReason: 'Confirm demo timing',
    reminderNotifiedAt: null,
  };

  Lead.find = () => ({ lean: async () => [dueLead] });
  Lead.findOneAndUpdate = () => ({
    lean: async () => ({ ...dueLead, reminderNotifiedAt: new Date() }),
  });

  const employees = new Map([
    ['caller_1', { id: 'caller_1', name: 'Kabilan', phone: '8637629228', role: 'caller', managerId: 'tl_1', managerName: 'Praveen' }],
    ['tl_1', { id: 'tl_1', name: 'Praveen', phone: '7845725200', role: 'team_leader', managerId: '', managerName: '' }],
  ]);
  Employee.findOne = (query) => ({
    select: () => ({
      lean: async () => {
        if (query && query.id) return employees.get(query.id) || null;
        if (query && Array.isArray(query.$or)) {
          for (const clause of query.$or) {
            if (clause.id && employees.has(clause.id)) return employees.get(clause.id);
          }
        }
        return null;
      },
    }),
  });

  const created = [];
  Notification.create = async (doc) => {
    created.push(doc);
    return doc;
  };

  const emitted = [];
  const fakeIo = {
    to: (room) => ({
      emit: (event, payload) => emitted.push({ room, event, payload }),
    }),
  };

  try {
    const dispatched = await checkDueLeadReminders(fakeIo, new Date('2026-12-18T11:01:00.000Z'));
    assert.strictEqual(dispatched.length, 1);
    assert.strictEqual(created.length, 3);

    const callerNotif = created.find((n) => n.recipientId === 'caller_1');
    assert.ok(callerNotif);
    assert.ok(callerNotif.title.includes('Sivakumar A'));
    assert.ok(callerNotif.message.includes('Confirm demo timing'));
    assert.ok(callerNotif.message.includes('Date:'));

    const tlNotif = created.find((n) => n.recipientId === 'tl_1');
    assert.ok(tlNotif);
    assert.ok(tlNotif.title.includes('Kabilan'));
    assert.ok(tlNotif.message.includes('Agent: Kabilan'));
    assert.ok(tlNotif.message.includes('Client: Sivakumar A'));
    assert.ok(tlNotif.message.includes('Confirm demo timing'));

    assert.ok(emitted.some((e) => e.room === 'employee:caller_1' && e.event === 'leadReminder'));
    assert.ok(emitted.some((e) => e.room === 'employee:tl_1' && e.event === 'leadReminder'));
  } finally {
    Lead.find = origLeadFind;
    Lead.findOneAndUpdate = origLeadFindOneAndUpdate;
    Employee.findOne = origEmpFindOne;
    Notification.create = origNotifCreate;
  }
});
