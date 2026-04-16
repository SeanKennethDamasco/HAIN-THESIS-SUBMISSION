import React from "react";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import { format, addDays, startOfWeek } from "date-fns";

const WeekCalendar = ({
  selectedDate,
  onSelectDate,
  markedDates = [],
}: {
  selectedDate: Date;
  onSelectDate: (date: Date) => void;
  markedDates?: string[];
}) => {
  const weekStart = startOfWeek(selectedDate, { weekStartsOn: 0 });
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));

  return (
    <View>
      <Text style={styles.monthLabel}>
        {format(selectedDate, "MMMM yyyy")}
      </Text>
      <View style={styles.weekRow}>
        {days.map((day) => {
          const isSelected =
            format(day, "yyyy-MM-dd") === format(selectedDate, "yyyy-MM-dd");
          const isMarked = markedDates.includes(format(day, "yyyy-MM-dd"));

          return (
            <TouchableOpacity
              key={day.toString()}
              style={[
                styles.dayContainer,
                isSelected && styles.selectedContainer,
              ]}
              onPress={() => onSelectDate(day)}
            >
              <Text
                style={[styles.dayLabel, isSelected && styles.selectedText]}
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
                ]}
              >
                {format(day, "d")}
              </Text>
              {isMarked && <View style={styles.dot} />}
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  monthLabel: {
    fontSize: 18,
    fontWeight: "600",
    textAlign: "center",
    marginBottom: 12,
    color: "#1a1a1a",
  },
  weekRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "flex-start",
    width: "100%",
  },
  dayContainer: {
    width: `${100 / 7}%`,
    minWidth: 0,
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
  selectedDateText: {
    color: "#ffffff",
    backgroundColor: "#1B4332",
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
