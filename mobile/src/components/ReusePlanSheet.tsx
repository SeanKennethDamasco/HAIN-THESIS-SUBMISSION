import React, { useEffect, useMemo, useState } from "react";
import { View, TouchableOpacity, ActivityIndicator } from "react-native";
import { Calendar, DateData } from "react-native-calendars";
import { addDays, differenceInCalendarDays, format, parseISO } from "date-fns";
import Text from "./Text";
import SheetModal, { SheetSlide } from "./SheetModal";

/**
 * "Reuse Meal Plan": pick the dates to copy a plan onto. Tap a start day,
 * then an end day. A range longer than the plan repeats its days in order
 * (a 4-day plan over 2 weeks cycles 1-2-3-4-1-…); a shorter one is cut off.
 * Opens on the plan's own length starting today.
 *
 * A calendar instead of the native date picker: on Android that one is a
 * separate dialog that popped up over this sheet, and it picks one date only.
 */

const GREEN = "#194132";
const MAX_DAYS = 90; // matches the server (POST /meal-plan/:id/reuse)
const key = (d: Date) => format(d, "yyyy-MM-dd");

export default function ReusePlanSheet({
  visible,
  planDays,
  busy,
  onClose,
  onConfirm,
}: {
  visible: boolean;
  /** Length of the plan being reused, in days. */
  planDays: number;
  busy: boolean;
  onClose: () => void;
  onConfirm: (startDate: string, endDate: string) => void;
}) {
  const length = Math.max(1, planDays || 1);
  const today = key(new Date());
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState<string | null>(key(addDays(new Date(), length - 1)));

  // Every time it opens: the plan's length, starting today.
  useEffect(() => {
    if (!visible) return;
    setStart(key(new Date()));
    setEnd(key(addDays(new Date(), length - 1)));
  }, [visible, length]);

  const onDayPress = ({ dateString }: DateData) => {
    // First tap (or a tap before the start) picks the start; the next, the end.
    if (end || dateString < start) {
      setStart(dateString);
      setEnd(null);
      return;
    }
    const span = differenceInCalendarDays(parseISO(dateString), parseISO(start)) + 1;
    setEnd(span > MAX_DAYS ? key(addDays(parseISO(start), MAX_DAYS - 1)) : dateString);
  };

  const days = end ? differenceInCalendarDays(parseISO(end), parseISO(start)) + 1 : 0;

  const marked = useMemo(() => {
    const out: Record<string, any> = {};
    const last = end ?? start;
    for (let d = parseISO(start); key(d) <= last; d = addDays(d, 1)) {
      const k = key(d);
      out[k] = {
        color: k === start || k === last ? GREEN : "#dbe9e3",
        textColor: k === start || k === last ? "#ffffff" : GREEN,
        startingDay: k === start,
        endingDay: k === last,
      };
    }
    return out;
  }, [start, end]);

  const summary = !end
    ? "Now tap the last day."
    : days === length
      ? `${days} day${days === 1 ? "" : "s"} · the plan, once.`
      : days > length
        ? `${days} days · the plan's ${length} day${length === 1 ? "" : "s"} repeat to fill it.`
        : `${days} day${days === 1 ? "" : "s"} · the first ${days} of the plan's ${length} days.`;

  return (
    <SheetModal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <TouchableOpacity className="flex-1 justify-end bg-black/65" activeOpacity={1} onPress={onClose}>
        <SheetSlide
          as={TouchableOpacity}
          activeOpacity={1}
          onPress={() => {}}
          className="bg-white dark:bg-[#1c1c1e] rounded-t-3xl px-5 pt-6 pb-10"
        >
          <Text className="text-lg font-bold text-[#194132] dark:text-[#f2f2f7]">Reuse meal plan</Text>
          <Text className="text-sm text-gray-400 dark:text-[#8e8e93] mt-1 mb-3">
            Pick the dates to copy this plan onto: tap the first day, then the last.
          </Text>

          <Calendar
            minDate={today}
            current={start}
            markingType="period"
            markedDates={marked}
            onDayPress={onDayPress}
            enableSwipeMonths
            theme={{
              arrowColor: GREEN,
              monthTextColor: GREEN,
              textMonthFontWeight: "700",
              todayTextColor: GREEN,
              textDayFontSize: 14,
              textDisabledColor: "#d1d5db",
              calendarBackground: "transparent",
            }}
          />

          <View className="mt-3 rounded-2xl bg-[#EEF8F5] dark:bg-[#2c2c2e] px-4 py-3">
            <Text className="text-sm font-semibold text-[#194132] dark:text-[#f2f2f7]">
              {format(parseISO(start), "MMM d")}
              {end ? ` – ${format(parseISO(end), "MMM d, yyyy")}` : " – …"}
            </Text>
            <Text className="text-xs text-gray-500 dark:text-[#8e8e93] mt-0.5">{summary}</Text>
          </View>

          <TouchableOpacity
            onPress={() => end && onConfirm(start, end)}
            disabled={busy || !end}
            activeOpacity={0.85}
            className="py-3.5 rounded-2xl items-center mt-4"
            style={{ backgroundColor: GREEN, opacity: !end ? 0.5 : 1 }}
          >
            {busy ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <Text className="text-white font-semibold">Reuse plan</Text>
            )}
          </TouchableOpacity>
        </SheetSlide>
      </TouchableOpacity>
    </SheetModal>
  );
}
