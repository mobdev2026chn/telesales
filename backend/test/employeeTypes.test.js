const test = require('node:test');
const assert = require('node:assert');
const Employee = require('../src/models/Employee');
const EmployeeType = require('../src/models/EmployeeType');
const {
  DEFAULT_EMPLOYEE_TYPES,
  normalizeEmployeeTypeKey,
  formatEmployeeTypeLabel,
  ensureEmployeeTypeExists,
  listAllEmployeeTypes,
} = require('../src/utils/employeeTypes');

test('DEFAULT_EMPLOYEE_TYPES excludes others and keeps Sales Team & Project Coordinator', () => {
  const values = DEFAULT_EMPLOYEE_TYPES.map((t) => t.value);
  assert.deepStrictEqual(values, ['sales_team', 'project_coordinator']);
  assert.strictEqual(values.includes('others'), false);
});

test('normalizeEmployeeTypeKey normalizes built-in and custom names into keys', () => {
  assert.strictEqual(normalizeEmployeeTypeKey('Sales Team'), 'sales_team');
  assert.strictEqual(normalizeEmployeeTypeKey('Project Coordinator'), 'project_coordinator');
  assert.strictEqual(normalizeEmployeeTypeKey('Field Sales'), 'field_sales');
  assert.strictEqual(normalizeEmployeeTypeKey('  B2B / Enterprise  '), 'b2b_enterprise');
});

test('formatEmployeeTypeLabel formats built-in and custom keys cleanly', () => {
  assert.strictEqual(formatEmployeeTypeLabel('sales_team'), 'Sales Team');
  assert.strictEqual(formatEmployeeTypeLabel('project_coordinator'), 'Project Coordinator');
  assert.strictEqual(formatEmployeeTypeLabel('field_sales'), 'Field Sales');
  assert.strictEqual(formatEmployeeTypeLabel('B2B Sales'), 'B2B Sales');
});

test('Employee model accepts custom employeeType values without enum restriction', () => {
  const emp = new Employee({
    id: 'emp_test_custom_1',
    name: 'Test Agent',
    phone: '9876543210',
    employeeType: 'field_sales',
  });
  const err = emp.validateSync();
  assert.strictEqual(err, undefined);
  assert.strictEqual(emp.employeeType, 'field_sales');
});

test('ensureEmployeeTypeExists upserts custom types and skips built-in or reserved types', async () => {
  const upserts = [];
  const origFindOneAndUpdate = EmployeeType.findOneAndUpdate;
  EmployeeType.findOneAndUpdate = async (filter, update) => {
    upserts.push({ filter, update });
    return { value: filter.value, label: update.$setOnInsert.label };
  };
  try {
    assert.strictEqual(await ensureEmployeeTypeExists('sales_team'), 'sales_team');
    assert.strictEqual(await ensureEmployeeTypeExists('ALL'), 'sales_team');
    assert.strictEqual(upserts.length, 0);

    const key = await ensureEmployeeTypeExists('Field Sales', 'Field Sales');
    assert.strictEqual(key, 'field_sales');
    assert.strictEqual(upserts.length, 1);
    assert.deepStrictEqual(upserts[0].filter, { value: 'field_sales' });
    assert.strictEqual(upserts[0].update.$setOnInsert.label, 'Field Sales');
  } finally {
    EmployeeType.findOneAndUpdate = origFindOneAndUpdate;
  }
});

test('listAllEmployeeTypes merges defaults, saved custom types, and employee types while excluding legacy others', async () => {
  const origFind = EmployeeType.find;
  const origDistinct = Employee.distinct;
  EmployeeType.find = () => ({
    sort: () => ({
      lean: async () => [
        { value: 'project_coordinator', label: 'Project Coordinator', deleted: true },
        { value: 'b2b_sales', label: 'B2B Sales', deleted: false },
      ],
    }),
  });
  Employee.distinct = async () => ['sales_team', 'others', 'project_coordinator', 'support_desk'];
  try {
    const list = await listAllEmployeeTypes();
    assert.deepStrictEqual(list, [
      { value: 'sales_team', label: 'Sales Team' },
      { value: 'b2b_sales', label: 'B2B Sales' },
      { value: 'support_desk', label: 'Support Desk' },
    ]);
  } finally {
    EmployeeType.find = origFind;
    Employee.distinct = origDistinct;
  }
});
