import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiDelete, apiGet, apiPatch, apiPost, apiPut } from './client';

export interface ListResponse<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

// Список журнала с фильтрами
// keepPrevious: пока грузится выборка с новыми параметрами, отдавать прежние данные —
// таблица не размонтируется, и открытый в её шапке фильтр (с календарём) не закрывается.
export function useList<T>(entity: string, params: Record<string, unknown> = {}, opts: { keepPrevious?: boolean } = {}) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
  }
  const query = qs.toString();
  return useQuery({
    queryKey: [entity, params],
    queryFn: () => apiGet<ListResponse<T>>(`/${entity}${query ? `?${query}` : ''}`),
    ...(opts.keepPrevious ? { placeholderData: keepPreviousData } : {}),
  });
}

// Какие наборы данных затрагивает изменение сущности. Запись влияет и на другие
// вкладки (платёж меняет остаток операции и предоплаты, консультация — воронку/KPI),
// поэтому инвалидируем связанные ключи точечно, а не «все запросы разом».
// Ключи соответствуют реальным queryKey страниц (dashboard/prepayments/kpi-report/
// patient-card/errors — отдельные ключи, а не «reports»). invalidateQueries по
// префиксу накрывает и производные (['patients','picker',…] и т.п.).
const RELATED_KEYS: Record<string, string[]> = {
  // Платёж закрывает строки графика рассрочки → обновляем раздел «Рассрочка» и счётчик напоминаний.
  payments: ['payments', 'operations', 'prepayments', 'dashboard', 'kpi-report', 'patient-card', 'errors', 'dictionaries', 'installments', 'notifications'],
  consultations: ['consultations', 'payments', 'prepayments', 'dashboard', 'kpi-report', 'patient-card', 'errors', 'dictionaries'],
  operations: ['operations', 'payments', 'prepayments', 'dashboard', 'kpi-report', 'patient-card', 'errors', 'installments', 'notifications'],
  // Рассрочка клиники: оформление влияет на KPI менеджера (зачёт после взноса) и напоминания.
  installments: ['installments', 'notifications', 'kpi-report'],
  patients: ['patients', 'consultations', 'operations', 'payments', 'prepayments', 'dashboard', 'patient-card', 'errors'],
  // Модуль расходов: списание меняет остаток склада; приход меняет склад и номенклатуру
  writeoffs: ['writeoffs', 'stock', 'nomenclature', 'patients'],
  receipts: ['receipts', 'stock', 'nomenclature'],
  // Модуль выплат врачам: справочники конструктора. Ключи совпадают с queryKey
  // вкладок экрана «Настройки выплат» (PayoutSettings). Схема зависит от врачей и
  // компонентов, поэтому её ключ инвалидируется вместе с ними.
  'payout-payees': ['payout-payees', 'payout-schemes'],
  'payout-components': ['payout-components', 'payout-schemes'],
  'payout-acquiring': ['payout-acquiring'],
  'payout-anesthesia': ['payout-anesthesia'],
  'payout-norms': ['payout-norms'],
  'payout-schemes': ['payout-schemes'],
  'payout-sheets': ['payout-sheets'],
};

// Универсальные мутации CRUD
export function useCrudMutations(entity: string) {
  const qc = useQueryClient();
  const invalidate = () => {
    const keys = RELATED_KEYS[entity] ?? [entity];
    for (const k of keys) qc.invalidateQueries({ queryKey: [k] });
  };

  const create = useMutation({
    mutationFn: (data: unknown) => apiPost(`/${entity}`, data),
    onSuccess: invalidate,
  });
  const update = useMutation({
    mutationFn: ({ id, data }: { id: number; data: unknown }) => apiPut(`/${entity}/${id}`, data),
    onSuccess: invalidate,
  });
  const remove = useMutation({
    mutationFn: (id: number) => apiDelete(`/${entity}/${id}`),
    onSuccess: invalidate,
  });
  const restore = useMutation({
    mutationFn: (id: number) => apiPatch(`/${entity}/${id}/restore`),
    onSuccess: invalidate,
  });

  return { create, update, remove, restore };
}
