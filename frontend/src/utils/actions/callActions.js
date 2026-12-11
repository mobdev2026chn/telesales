// CALL LOG: calls of the chosen range (scoped by the server exactly like the dashboard)
import { CALLS_FETCH_LIMIT } from '../../data/constants';
import { selectScope } from '../../redux/selectors';
import {
  callsFailed, callsLoaded, callsRequested, callsScopeReset, customRangeChanged, rangeChanged,
} from '../../redux/slices/callsSlice';
import store from '../../redux/store';
import { mapCall } from '../mappers';
import { effectiveRangeBounds, normalizeCustomRange } from '../periods';
import { callService } from '../services';

const { dispatch, getState } = store;

export async function fetchCalls(append = false) {
  const reqId = getState().calls.reqId + 1;
  dispatch(callsRequested(reqId));
  const state = getState();
  const { from, to, custom } = effectiveRangeBounds(state.calls, 6);
  const queryTo = custom ? new Date(to.getTime() - 1) : to;
  const scopeKey = selectScope(state).scopeParam;
  let qs = `?from=${encodeURIComponent(from.toISOString())}&to=${encodeURIComponent(queryTo.toISOString())}&limit=${CALLS_FETCH_LIMIT}${scopeKey}`;
  if (custom) qs += '&sort=asc';
  if (append) {
    if (custom) {
      const offset = state.calls.meta.fetchedCount || state.calls.list.length;
      if (offset > 0) qs += `&offset=${offset}`;
    } else if (state.calls.meta.oldest) {
      qs += `&before=${encodeURIComponent(state.calls.meta.oldest)}`;
    }
  }
  try {
    const json = await callService.list(qs);
    if (getState().calls.reqId !== reqId) return;   // a newer request was made meanwhile
    dispatch(callsLoaded({
      append,
      list: (json.calls || []).map(mapCall).filter(Boolean),
      rawCount: json.rawCount,
      total: json.total,
      hasMore: json.hasMore,
      scopeKey,
    }));
  } catch (e) {
    if (getState().calls.reqId === reqId) dispatch(callsFailed(e.message));
  }
}

export async function changeCallRange(val) {
  dispatch(rangeChanged(val));
  await fetchCalls(false);
}

export async function changeCallCustomRange(from, to) {
  const norm = normalizeCustomRange(from, to);
  dispatch(customRangeChanged({ from: norm.from, to: norm.to }));
  await fetchCalls(false);
}

// "View as" changed since these calls were loaded: reload them for the new scope
export function reloadCallsForScope() {
  dispatch(callsScopeReset());
  fetchCalls(false);
}
