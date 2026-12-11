// Derived, memoised views of the store shared by every page
import { createSelector } from '@reduxjs/toolkit';
import { mergeEmployeeTypeOptions } from '../utils/employeeTypes';
import {
  authId, buildScopeParam, getActiveUser, isDialable, isRealAdmin, makeCallInScope, makeLeadInScope,
  realRole, visibleUsers, whenParam,
} from '../utils/scope';

const selUsers = (s) => s.users.list;
const selEmployeeTypes = (s) => s.users.employeeTypes;
const selEmployeeTypesLoaded = (s) => s.users.employeeTypesLoaded;
const selAuthUser = (s) => s.auth.authUser;
const selViewAsId = (s) => s.auth.viewAsId;

// Who is signed in, whose view is active ("view as"), and everyone that view may see
export const selectScope = createSelector([selUsers, selAuthUser, selViewAsId], (users, authUser, viewAsId) => {
  const ctx = { users, authUser, viewAsId };
  const me = getActiveUser(ctx);
  const visible = visibleUsers(ctx, me);
  const scoped = visible.filter(u => u.role !== 'ADMIN');
  return {
    users,
    authUser,
    viewAsId,
    me,
    visible,
    visibleIds: new Set(visible.map(u => u.id)),
    scoped,                                   // everyone in view who makes calls
    dialable: scoped.filter(isDialable),      // callers, junior managers, team leaders
    scopeParam: buildScopeParam(me, scoped),  // "&callerIds=…" for "view as" requests
    isRealAdmin: isRealAdmin(ctx),
    authId: authId(ctx),
    realRole: realRole(ctx),
    isCallInScope: makeCallInScope(me, scoped),
    isLeadInScope: makeLeadInScope(me, scoped),
  };
});

export const selectEmployeeTypeOptions = createSelector(
  [selEmployeeTypes, selUsers, selEmployeeTypesLoaded],
  (savedTypes, users, loaded) => mergeEmployeeTypeOptions(savedTypes, users, loaded),
);

export const selectTypeFilterOptions = createSelector(
  [selectEmployeeTypeOptions],
  (typeOptions) => [{ value: 'ALL', label: 'ALL TYPES' }, ...typeOptions],
);

export const selectEmployeeTypeLabels = createSelector(
  [selectEmployeeTypeOptions],
  (typeOptions) => Object.fromEntries(typeOptions.map((o) => [o.value, o.label])),
);

export const selectScopedLeads = createSelector(
  [(s) => s.leads.list, selectScope],
  (leads, scope) => leads.filter(scope.isLeadInScope),
);

// "&employeeType=…" for a chosen Type filter ('' for ALL)
const employeeTypeParam = (typeFilter) => (typeFilter && typeFilter !== 'ALL'
  ? `&employeeType=${encodeURIComponent(typeFilter)}`
  : '');

// Request keys: the server numbers are cached per period + scope
export const selectDashKey = (s) => {
  const typeParam = employeeTypeParam(s.dashboard.typeFilter);
  const { period, customDate, customFrom, customTo } = s.dashboard;
  return `?${whenParam(period, customDate, customFrom, customTo)}${selectScope(s).scopeParam}${typeParam}`;
};
// Phone health: days + the same scope / type params as the dashboard
export const selectPhKey = (s) =>
  `?days=${encodeURIComponent(s.phoneHealth.days)}${selectScope(s).scopeParam}${employeeTypeParam(s.phoneHealth.typeFilter)}`;
export const selectLbKey = (s) => {
  const { period, customDate, customFrom, customTo } = s.leaderboard;
  return `?${whenParam(period, customDate, customFrom, customTo)}${selectScope(s).scopeParam}`;
};
export const selectUdKey = (s) => {
  const { userId, period, date, customFrom, customTo } = s.userDetail;
  return `${userId}|${whenParam(period, date, customFrom, customTo)}`;
};

// Call Recordings: one agent picked → that agent only (inside the viewer's scope); otherwise the scope (+ typeFilter)
export const selectRecsQueryKey = (s) => {
  const { agent, typeFilter } = s.recordings;
  const base = agent && agent !== 'ALL' ? `&callerIds=${encodeURIComponent(agent)}` : selectScope(s).scopeParam;
  return `${base}${employeeTypeParam(typeFilter)}`;
};
