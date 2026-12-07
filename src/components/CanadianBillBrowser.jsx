import React, { useRef, useState } from 'react';
import { CA_BILL_FILTERS, CA_BILLS_PAGE_SIZE, applySelectFilters, countByFilter, filterOptions, viewCanadianBills } from '../utils/canadianBillBrowse';

const NO_SELECTS = { chamber: 'all', billType: 'all', stage: 'all', currentChamber: 'all' };

/**
 * Search, status filter, select filters (chamber of origin, bill type, current stage and chamber) and simple pagination
 * for the (already official, already sorted) Canadian bills list. It owns its own small state, keeps the incoming order,
 * and renders each bill through `renderBill`, so the caller's card (official fields, source link, vote buttons) is
 * unchanged. Select options come from the bills present; a select with fewer than two options is not shown.
 */
export default function CanadianBillBrowser({ bills, renderBill, pageSize = CA_BILLS_PAGE_SIZE }) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [selects, setSelects] = useState(NO_SELECTS);
  const [requestedPage, setRequestedPage] = useState(1);
  const topRef = useRef(null);

  const options = filterOptions(bills);
  const counts = countByFilter(applySelectFilters(bills, selects));
  const view = viewCanadianBills(bills, { query, filter, page: requestedPage, pageSize, ...selects });

  const changeQuery = (value) => { setQuery(value); setRequestedPage(1); };
  const changeFilter = (key) => { setFilter(key); setRequestedPage(1); };
  const changeSelect = (key, value) => { setSelects((s) => ({ ...s, [key]: value })); setRequestedPage(1); };
  const goToPage = (p) => {
    setRequestedPage(p);
    if (topRef.current && typeof topRef.current.scrollIntoView === 'function') topRef.current.scrollIntoView({ block: 'start' });
  };
  const selectsOn = Object.values(selects).some((v) => v !== 'all');
  const filtering = query.trim() !== '' || filter !== 'all' || selectsOn;
  const clearAll = () => { setQuery(''); setFilter('all'); setSelects(NO_SELECTS); setRequestedPage(1); };

  const selectDefs = [
    { key: 'chamber', label: 'Introduced in', all: 'Either chamber', values: options.chambers },
    { key: 'billType', label: 'Bill type', all: 'All bill types', values: options.billTypes },
    { key: 'stage', label: 'Current stage', all: 'Any stage', values: options.stages },
    { key: 'currentChamber', label: 'Currently before', all: 'Either chamber', values: options.currentChambers },
  ].filter((d) => d.values.length > 1);

  return (
    <div ref={topRef} data-testid="ca-bill-browser">
      <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-4 mb-6">
        <label htmlFor="ca-bill-search" className="block text-sm font-semibold text-gray-700 mb-1">Find a bill</label>
        <input
          id="ca-bill-search"
          type="search"
          value={query}
          onChange={(e) => changeQuery(e.target.value)}
          placeholder="Bill number (C-5) or title"
          autoComplete="off"
          className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
        />
        <div className="flex flex-wrap gap-2 mt-3" role="group" aria-label="Filter bills by status">
          {CA_BILL_FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              aria-pressed={filter === f.key}
              onClick={() => changeFilter(f.key)}
              className={`px-3 py-1.5 rounded-full text-sm font-medium border transition-colors ${filter === f.key ? 'bg-green-600 text-white border-green-600' : 'bg-white text-gray-700 border-gray-300 hover:border-green-400'}`}
            >
              {f.label} <span className="opacity-75">({counts[f.key]})</span>
            </button>
          ))}
        </div>
        {selectDefs.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mt-3" data-testid="ca-bill-selects">
            {selectDefs.map((d) => (
              <label key={d.key} className="text-xs font-semibold text-gray-600">
                {d.label}
                <select
                  value={selects[d.key]}
                  onChange={(e) => changeSelect(d.key, e.target.value)}
                  className="mt-1 block w-full border border-gray-300 rounded-lg px-2 py-1.5 text-sm font-normal text-gray-800 bg-white"
                >
                  <option value="all">{d.all}</option>
                  {d.values.map((v) => <option key={v} value={v}>{v}</option>)}
                </select>
              </label>
            ))}
          </div>
        )}
        <p className="text-xs text-gray-500 mt-3" role="status" aria-live="polite" data-testid="ca-bill-range">
          {view.total === 0 ? 'No bills match.' : `Showing ${view.from}–${view.to} of ${view.total} bills`}
          {filtering && view.total > 0 && (
            <button type="button" onClick={clearAll} className="ml-2 text-blue-700 underline">Clear filters</button>
          )}
        </p>
      </div>

      {view.total === 0 ? (
        <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-6 text-center">
          <h3 className="text-lg font-semibold text-gray-800 mb-2">No bills match your search</h3>
          {filtering && (
            <button type="button" onClick={clearAll} className="text-blue-700 underline font-medium">
              Clear search and filters
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-6">{view.items.map((bill) => <React.Fragment key={bill.id}>{renderBill(bill)}</React.Fragment>)}</div>
      )}

      {view.totalPages > 1 && (
        <nav className="flex items-center justify-between gap-3 mt-8" aria-label="Bills pages">
          <button
            type="button"
            onClick={() => goToPage(view.page - 1)}
            disabled={view.page <= 1}
            className="px-4 py-2 rounded-lg border border-gray-300 bg-white text-sm font-medium text-gray-700 disabled:opacity-40"
          >
            ← Previous
          </button>
          <span className="text-sm text-gray-600" data-testid="ca-bill-page">Page {view.page} of {view.totalPages}</span>
          <button
            type="button"
            onClick={() => goToPage(view.page + 1)}
            disabled={view.page >= view.totalPages}
            className="px-4 py-2 rounded-lg border border-gray-300 bg-white text-sm font-medium text-gray-700 disabled:opacity-40"
          >
            Next →
          </button>
        </nav>
      )}
    </div>
  );
}
