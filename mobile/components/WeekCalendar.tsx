import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ScrollView,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
} from "react-native";
import {
  format,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  startOfMonth,
  startOfWeek,
} from "date-fns";

const WeekCalendar = ({
  selectedDate,
  onSelectDate,
  markedDates = [],
}: {
  selectedDate: Date;
  onSelectDate: (date: Date) => void;
  markedDates?: string[];
}) => {
  const scrollRef = useRef<ScrollView>(null);
  const [containerWidth, setContainerWidth] = useState(0);
  const dayWidth = containerWidth > 0 ? containerWidth / 7 : 0;
  const days = useMemo(
    () =>
      eachDayOfInterval({
        start: startOfWeek(startOfMonth(selectedDate), { weekStartsOn: 0 }),
        end: endOfWeek(endOfMonth(selectedDate), { weekStartsOn: 0 }),
      }),
    [selectedDate],
  );
  const visibleWeekStart = startOfWeek(selectedDate, { weekStartsOn: 0 });
  const visibleWeekStartIndex = days.findIndex(
    (day) => format(day, "yyyy-MM-dd") === format(visibleWeekStart, "yyyy-MM-dd"),
  );

  useEffect(() => {
    if (dayWidth === 0 || visibleWeekStartIndex < 0) return;
    scrollRef.current?.scrollTo({
      x: Math.max(0, visibleWeekStartIndex * dayWidth),
      animated: false,
    });
  }, [dayWidth, visibleWeekStartIndex]);

  return (
    <View
      onLayout={(event) => setContainerWidth(event.nativeEvent.layout.width)}
    >
      <View style={styles.monthHeader}>
        <Text style={styles.monthLabel}>
          {format(selectedDate, "MMMM yyyy")}
        </Text>
        <View style={styles.weekPill}>
          <Text style={styles.weekPillText}>
            Week {Math.ceil((selectedDate.getDate() + startOfMonth(selectedDate).getDay()) / 7)}
          </Text>
        </View>
      </View>
      <ScrollView
        ref={scrollRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        snapToInterval={dayWidth * 7}
        disableIntervalMomentum
        decelerationRate="fast"
        contentContainerStyle={styles.monthRow}
      >
        {days.map((day) => {
          const isSelected =
            format(day, "yyyy-MM-dd") === format(selectedDate, "yyyy-MM-dd");
          const isMarked = markedDates.includes(format(day, "yyyy-MM-dd"));
          const isCurrentMonth =
            format(day, "yyyy-MM") === format(selectedDate, "yyyy-MM");

          return (
            <TouchableOpacity
              key={day.toString()}
              style={[
                styles.dayContainer,
                isSelected && styles.selectedContainer,
                dayWidth > 0 && { width: dayWidth },
                !isCurrentMonth && styles.outsideMonthContainer,
              ]}
              onPress={() => isCurrentMonth && onSelectDate(day)}
              disabled={!isCurrentMonth}
            >
              <Text
                style={[
                  styles.dayLabel,
                  isSelected && styles.selectedText,
                  !isCurrentMonth && styles.outsideMonthText,
                ]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.85}
              >
                {format(day, "EEE")}
              </Text>
              <Text
                style={[
                  styles.dateLabel,
                  isSelected && styles.selectedDateText,
                  !isCurrentMonth && styles.outsideMonthDate,
                ]}
              >
                {format(day, "d")}
              </Text>
              {isMarked && <View style={styles.dot} />}
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  monthHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
    paddingHorizontal: 4,
  },
  monthLabel: {
    fontSize: 20,
    fontWeight: "700",
    color: "#1a1a1a",
  },
  weekPill: {
    backgroundColor: "#EEF8F5",
    borderWidth: 1,
    borderColor: "#d4ece5",
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  weekPillText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#194132",
  },
  monthRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    paddingBottom: 4,
  },
  dayContainer: {
    alignItems: "center",
    minHeight: 74,
    paddingTop: 8,
    paddingBottom: 12,
    gap: 2,
    borderRadius: 10,
  },
  selectedContainer: {
    backgroundColor: "#1B4332",
    borderRadius: 10,
  },
  outsideMonthContainer: {
    opacity: 0.35,
  },
  dayLabel: {
    fontSize: 11,
    fontWeight: "600",
    color: "#6b7280",
    marginBottom: 4,
    textAlign: "center",
    width: "100%",
    paddingHorizontal: 2,
  },
  dateLabel: {
    width: 32,
    height: 32,
    fontSize: 15,
    fontWeight: "500",
    backgroundColor: "#EEF8F5",
    color: "#374151",
    borderRadius: 8,
    textAlign: "center",
    textAlignVertical: "center",
    lineHeight: 32,
  },
  selectedText: {
    color: "#ffffff",
  },
  outsideMonthText: {
    color: "#9ca3af",
  },
  selectedDateText: {
    color: "#ffffff",
    backgroundColor: "#1B4332",
  },
  outsideMonthDate: {
    backgroundColor: "#f3f4f6",
    color: "#9ca3af",
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: "#f59e0b",
    marginTop: 5,
  },
});

export default WeekCalendar;
