import { useEffect, useState, type ReactNode } from 'react';
import { loadSession, saveSession } from '../lib/persist';
import dayjs from 'dayjs';
import { useList, useCrudMutations } from '../api/hooks';
import { useAuth } from '../lib/auth';
import { EntityForm, type Field } from './EntityForm';
import { ExportPeriodButton } from './ExportPeriodButton';
import { Table, type Column } from './Table';
import { Modal, PageHeader, Pagination, Spinner, EmptyState } from './ui';

export interface JournalRecord {
  id: number;
  createdBy?: number | null;
  createdAt?: string;
}

interface Props<T extends JournalRecord> {
  entity: string;
  title: string;
  subtitle?: string;
  columns: Column<T>[];
  fields: Field[];
  exportJournal?: string;
  extraParams?: Record<string, unknown>;
  renderFilters?: (params: Record<string, unknown>, setParam: (k: string, v: unknown) => void) => ReactNode;
  onRowClick?: (row: T) => void;
  newButtonLabel?: string;
  // Дополнительные кнопки в колонке действий (например, «Итог» у консультаций)
  rowActions?: (row: T) => ReactNode;
  // Кастомное правило доступности кнопки «Изменить» (иначе — общее canEditRow)
  rowEditable?: (row: T, user: { id: number; role: string } | null) => boolean;
  // Доп. кнопки в шапке (например, «Возврат» в Кассе)
  headerActions?: ReactNode;
  // Классы для строки (например, подсветка просроченных консультаций без итога)
  rowClassName?: (row: T) => string;
  // Ненавязчивое уведомление над таблицей (получает загруженные строки)
  notice?: (rows: T[]) => ReactNode;
  // Проброс в EntityForm для сущностей со связями (напр. участники операции):
  // начальные служебные значения формы (зависят от редактируемой строки),
  // доп. секция под полями и преобразование payload перед отправкой.
  formExtraInitial?: (editing: T | null) => Record<string, unknown>;
  renderFormExtra?: (values: Record<string, unknown>, set: (name: string, value: unknown) => void) => ReactNode;
  transformPayload?: (payload: Record<string, unknown>, values: Record<string, unknown>) => Record<string, unknown>;
}

export function canEditRow(row: JournalRecord, user: { id: number; role: string } | null): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  if (row.createdBy !== user.id) return false;
  return row.createdAt ? dayjs(row.createdAt).isSame(dayjs(), 'day') : false;
}

export function JournalPage<T extends JournalRecord>({
  entity,
  title,
  subtitle,
  columns,
  fields,
  exportJournal,
  extraParams,
  renderFilters,
  onRowClick,
  newButtonLabel = 'Добавить',
  rowActions,
  rowEditable,
  headerActions,
  rowClassName,
  notice,
  formExtraInitial,
  renderFormExtra,
  transformPayload,
}: Props<T>) {
  const { user, isAdmin } = useAuth();
  // Фильтры/поиск/страница переживают переходы между вкладками (sessionStorage на время сессии).
  const paramsKey = `journal:${entity}`;
  const [params, setParams] = useState<Record<string, unknown>>(() => loadSession(paramsKey, { page: 1, search: '' }));
  useEffect(() => saveSession(paramsKey, params), [paramsKey, params]);
  const setParam = (k: string, v: unknown) => setParams((s) => ({ ...s, [k]: v, ...(k !== 'page' ? { page: 1 } : {}) }));

  const query = { ...params, ...(extraParams ?? {}) };
  const { data, isLoading, isError } = useList<T>(entity, query, { keepPrevious: true });
  const { create, update, remove, restore } = useCrudMutations(entity);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<T | null>(null);

  const openCreate = () => {
    setEditing(null);
    setModalOpen(true);
  };
  const openEdit = (row: T) => {
    setEditing(row);
    setModalOpen(true);
  };

  const actionsColumn: Column<T> = {
    header: '',
    align: 'right',
    cell: (row) => (
      <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
        {rowActions?.(row)}
        {(rowEditable ? rowEditable(row, user) : canEditRow(row, user)) && (
          <button className="btn-ghost px-2 py-1 text-xs" onClick={() => openEdit(row)}>
            Изменить
          </button>
        )}
        {isAdmin && (
          <button
            className="btn-danger px-2 py-1 text-xs"
            onClick={() => {
              if (confirm('Удалить запись? Её можно восстановить в аудите.')) remove.mutate(row.id);
            }}
          >
            Удалить
          </button>
        )}
      </div>
    ),
  };

  return (
    <div>
      <PageHeader
        title={title}
        subtitle={subtitle}
        actions={
          <>
            {headerActions}
            {exportJournal && <ExportPeriodButton journal={exportJournal} />}
            <button className="btn-primary" onClick={openCreate}>
              + {newButtonLabel}
            </button>
          </>
        }
      />

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <input
          className="input max-w-xs"
          placeholder="Поиск…"
          value={(params.search as string) ?? ''}
          onChange={(e) => setParam('search', e.target.value)}
        />
        {renderFilters?.(params, setParam)}
      </div>

      {isLoading ? (
        <Spinner />
      ) : isError ? (
        <EmptyState>Не удалось загрузить данные. Обновите страницу или войдите заново.</EmptyState>
      ) : !data ? (
        <EmptyState>Записей не найдено</EmptyState>
      ) : (
        <>
          {notice?.(data.items)}
          {/* Таблица остаётся и при пустой выборке: в её шапке фильтры столбцов —
              иначе фильтр, давший 0 записей, нельзя было бы ни дозаполнить, ни сбросить. */}
          <Table
            columns={[...columns, actionsColumn]}
            rows={data.items}
            onRowClick={onRowClick}
            filters={params}
            onFilter={setParam}
            rowClassName={rowClassName}
            emptyText="Записей не найдено"
          />
          <Pagination
            page={data.page}
            pageSize={data.pageSize}
            total={data.total}
            onPage={(p) => setParam('page', p)}
          />
        </>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        wide
        title={editing ? `Редактирование · ${title}` : `Новая запись · ${title}`}
      >
        <EntityForm
          fields={fields}
          initial={editing ?? undefined}
          extraInitial={formExtraInitial ? formExtraInitial(editing ?? null) : undefined}
          renderExtra={renderFormExtra}
          transformPayload={transformPayload}
          onSubmit={(payload) =>
            editing ? update.mutateAsync({ id: editing.id, data: payload }) : create.mutateAsync(payload)
          }
          onDone={() => setModalOpen(false)}
        />
      </Modal>
    </div>
  );
}
