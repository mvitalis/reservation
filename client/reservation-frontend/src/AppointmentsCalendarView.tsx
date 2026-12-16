import React, { useState, useMemo } from 'react';
import { ChevronLeft, ChevronRight, Calendar as CalendarIcon, Clock } from 'lucide-react';

export interface CalendarBookingItem {
  id: string;
  customer_name: string;
  customer_email: string;
  customer_phone: string;
  booking_start: string;
  booking_end: string;
  status: 'confirmed' | 'completed' | 'cancelled' | 'no-show';
  services?: {
    name: string;
    duration_minutes: number;
    price: string;
  } | null;
  locations?: {
    name: string;
  } | null;
  staff?: {
    name: string;
  } | null;
}

interface AppointmentsCalendarViewProps {
  bookings: CalendarBookingItem[];
  onStatusChange: (bookingId: string, newStatus: string) => void;
}

const WEEKDAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const STATUS_LABELS_EN: Record<CalendarBookingItem['status'], string> = {
  confirmed: 'Confirmed',
  completed: 'Completed',
  cancelled: 'Cancelled',
  'no-show': 'No-Show',
};

function toDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatDateKeyEn(dateKey: string): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  if (!year || !month || !day) return dateKey;
  const dateObj = new Date(year, month - 1, day);
  return dateObj.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

export const AppointmentsCalendarView: React.FC<AppointmentsCalendarViewProps> = ({
  bookings,
  onStatusChange,
}) => {
  const todayKey = toDateKey(new Date());
  const [currentMonth, setCurrentMonth] = useState<Date>(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [selectedDateKey, setSelectedDateKey] = useState<string>(todayKey);

  // Group appointments by local YYYY-MM-DD date
  const bookingsByDay = useMemo(() => {
    const map: Record<string, CalendarBookingItem[]> = {};
    for (const booking of bookings) {
      const d = new Date(booking.booking_start);
      if (Number.isNaN(d.getTime())) continue;
      const key = toDateKey(d);
      if (!map[key]) map[key] = [];
      map[key].push(booking);
    }
    Object.keys(map).forEach((key) => {
      map[key].sort(
        (a, b) => new Date(a.booking_start).getTime() - new Date(b.booking_start).getTime()
      );
    });
    return map;
  }, [bookings]);

  // Month grid cells (including leading empty days before start of month)
  const calendarDays = useMemo(() => {
    const year = currentMonth.getFullYear();
    const month = currentMonth.getMonth();
    const firstDayOfMonth = new Date(year, month, 1);
    const startWeekday = firstDayOfMonth.getDay(); // 0 = Sunday
    const daysInMonth = new Date(year, month + 1, 0).getDate();

    const cells: Array<{ date: Date | null; key: string | null }> = [];
    for (let i = 0; i < startWeekday; i++) {
      cells.push({ date: null, key: null });
    }
    for (let day = 1; day <= daysInMonth; day++) {
      const dateObj = new Date(year, month, day);
      cells.push({ date: dateObj, key: toDateKey(dateObj) });
    }
    return cells;
  }, [currentMonth]);

  const selectedDayBookings = bookingsByDay[selectedDateKey] || [];

  const handlePrevMonth = () => {
    setCurrentMonth((prev) => new Date(prev.getFullYear(), prev.getMonth() - 1, 1));
  };

  const handleNextMonth = () => {
    setCurrentMonth((prev) => new Date(prev.getFullYear(), prev.getMonth() + 1, 1));
  };

  const getStatusStyle = (status: CalendarBookingItem['status']) => {
    switch (status) {
      case 'completed':
        return 'bg-green-100 dark:bg-green-950/60 text-green-800 dark:text-green-300 border-green-200 dark:border-green-800';
      case 'cancelled':
        return 'bg-red-100 dark:bg-red-950/60 text-red-800 dark:text-red-300 border-red-200 dark:border-red-800';
      case 'no-show':
        return 'bg-gray-200 dark:bg-slate-800 text-gray-800 dark:text-slate-300 border-gray-300 dark:border-slate-700';
      default:
        return 'bg-purple-100 dark:bg-purple-950/60 text-purple-800 dark:text-purple-300 border-purple-200 dark:border-purple-800';
    }
  };

  const monthTitleEn = currentMonth.toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  });

  return (
    <div className="bg-white dark:bg-slate-900 rounded-xl shadow-sm border border-gray-200 dark:border-slate-800 p-6 space-y-6 transition-colors">
      {/* Calendar Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-gray-200 dark:border-slate-800 pb-4">
        <div className="space-y-2">
          <div className="flex items-center gap-2.5">
            <CalendarIcon className="w-5 h-5 text-purple-600 dark:text-purple-400" />
            <div>
              <h3 className="text-lg font-bold text-gray-900 dark:text-slate-100">
                Appointments Calendar
              </h3>
              <p className="text-xs text-gray-500 dark:text-slate-400">
                Click any date to inspect scheduled appointments for that day
              </p>
            </div>
          </div>

          {/* Status Legend */}
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
            <span className={`px-2 py-0.5 rounded border ${getStatusStyle('confirmed')}`}>
              Confirmed
            </span>
            <span className={`px-2 py-0.5 rounded border ${getStatusStyle('completed')}`}>
              Completed
            </span>
            <span className={`px-2 py-0.5 rounded border ${getStatusStyle('cancelled')}`}>
              Cancelled
            </span>
            <span className={`px-2 py-0.5 rounded border ${getStatusStyle('no-show')}`}>
              No-Show
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-center">
          <button
            type="button"
            onClick={() => {
              const now = new Date();
              setCurrentMonth(new Date(now.getFullYear(), now.getMonth(), 1));
              setSelectedDateKey(todayKey);
            }}
            className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-gray-300 dark:border-slate-700 text-gray-700 dark:text-slate-200 hover:bg-gray-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            Today
          </button>
          <button
            type="button"
            onClick={handlePrevMonth}
            aria-label="Previous month"
            className="p-2 rounded-lg border border-gray-300 dark:border-slate-700 text-gray-700 dark:text-slate-200 hover:bg-gray-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="min-w-[150px] text-center text-sm font-bold text-gray-900 dark:text-slate-100">
            {monthTitleEn}
          </span>
          <button
            type="button"
            onClick={handleNextMonth}
            aria-label="Next month"
            className="p-2 rounded-lg border border-gray-300 dark:border-slate-700 text-gray-700 dark:text-slate-200 hover:bg-gray-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Monthly Grid + Selected Day Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2">
          <div className="grid grid-cols-7 gap-1 text-center text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase mb-2">
            {WEEKDAYS_EN.map((d) => (
              <div key={d} className="py-1">
                {d}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1.5">
            {calendarDays.map((cell, idx) => {
              if (!cell.date || !cell.key) {
                return <div key={`empty-${idx}`} className="h-20 rounded-lg bg-transparent" />;
              }

              const dayBookings = bookingsByDay[cell.key] || [];
              const isSelected = cell.key === selectedDateKey;
              const isToday = cell.key === todayKey;

              return (
                <button
                  key={cell.key}
                  type="button"
                  onClick={() => setSelectedDateKey(cell.key!)}
                  className={`h-20 p-2 rounded-lg border text-left flex flex-col justify-between transition-all cursor-pointer ${
                    isSelected
                      ? 'border-purple-600 bg-purple-50 dark:bg-purple-950/50 ring-2 ring-purple-500/30'
                      : 'border-gray-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-purple-300 dark:hover:border-purple-700'
                  }`}
                >
                  <div className="flex items-center justify-between w-full">
                    <span
                      className={`text-xs font-bold px-1.5 py-0.5 rounded ${
                        isToday
                          ? 'bg-purple-600 text-white'
                          : 'text-gray-800 dark:text-slate-200'
                      }`}
                    >
                      {cell.date.getDate()}
                    </span>

                    {dayBookings.length > 0 && (
                      <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded-full bg-purple-100 dark:bg-purple-950 text-purple-700 dark:text-purple-300">
                        {dayBookings.length}
                      </span>
                    )}
                  </div>

                  <div className="space-y-0.5 overflow-hidden">
                    {dayBookings.slice(0, 2).map((b) => (
                      <div
                        key={b.id}
                        className={`text-[10px] font-medium truncate px-1.5 py-0.5 rounded border ${getStatusStyle(
                          b.status
                        )}`}
                      >
                        {new Date(b.booking_start).toLocaleTimeString('en-US', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}{' '}
                        {b.customer_name}
                      </div>
                    ))}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Side Panel for Selected Date */}
        <div className="bg-gray-50 dark:bg-slate-950/60 rounded-xl border border-gray-200 dark:border-slate-800 p-4 space-y-3">
          <h4 className="text-sm font-bold text-gray-900 dark:text-slate-100">
            Appointments on {formatDateKeyEn(selectedDateKey)}
          </h4>

          {selectedDayBookings.length === 0 ? (
            <p className="text-xs text-gray-500 dark:text-slate-400 py-6 text-center">
              No appointments scheduled for this day.
            </p>
          ) : (
            <div className="space-y-3 max-h-[420px] overflow-y-auto pr-1">
              {selectedDayBookings.map((b) => {
                const statusKey = (b.status || 'confirmed') as CalendarBookingItem['status'];
                return (
                  <div
                    key={b.id}
                    className="bg-white dark:bg-slate-900 p-3 rounded-lg border border-gray-200 dark:border-slate-800 space-y-2 shadow-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-purple-700 dark:text-purple-300">
                        <Clock className="w-3.5 h-3.5" />
                        {new Date(b.booking_start).toLocaleTimeString('en-US', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                      <span
                        className={`px-2 py-0.5 text-[10px] font-bold rounded-full border uppercase ${getStatusStyle(
                          statusKey
                        )}`}
                      >
                        {STATUS_LABELS_EN[statusKey] || 'Confirmed'}
                      </span>
                    </div>

                    <div>
                      <div className="text-sm font-bold text-gray-900 dark:text-slate-100">
                        {b.customer_name}
                      </div>
                      <div className="text-xs text-gray-600 dark:text-slate-400">
                        {b.services?.name || 'Service'}
                        {b.locations?.name ? ` • ${b.locations.name}` : ''}
                        {b.staff?.name ? ` • ${b.staff.name}` : ''}
                      </div>
                    </div>

                    <div className="pt-1">
                      <label htmlFor={`calendar-status-${b.id}`} className="sr-only">
                        Appointment status
                      </label>
                      <select
                        id={`calendar-status-${b.id}`}
                        name={`calendarStatus-${b.id}`}
                        value={statusKey}
                        onChange={(e) => onStatusChange(b.id, e.target.value)}
                        className="w-full p-1.5 text-xs border border-gray-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-gray-800 dark:text-slate-200 font-medium"
                      >
                        <option value="confirmed">Confirmed</option>
                        <option value="completed">Completed</option>
                        <option value="cancelled">Cancelled</option>
                        <option value="no-show">No-Show</option>
                      </select>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};