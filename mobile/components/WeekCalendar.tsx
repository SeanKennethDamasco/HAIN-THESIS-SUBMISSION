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
              >
                {format(day, "EEEEE")}
              </Text>
              <Text
                style={[styles.dateLabel, isSelected && styles.selectedText]}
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
    justifyContent: "space-around",
    paddingHorizontal: 8,
  },
  dayContainer: {
    alignItems: "center",
    paddingVertical: 10,
    gap: 3,
    paddingHorizontal: 6,
    borderRadius: 16,
  },
  selectedContainer: {
    backgroundColor: "#1B4332",
    borderRadius: 10,
  },
  dayLabel: {
    fontSize: 13,
    fontWeight: "600",
    color: "#6b7280",
    marginBottom: 4,
  },
  dateLabel: {
    fontSize: 16,
    fontWeight: "500",
    backgroundColor: "#EEF8F5",
    color: "#374151",
    padding: 10,
    borderRadius: 10,
  },
  selectedText: {
    color: "#ffffff",
    backgroundColor: "#1B4332",
  },
  dot: {
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: "orange",
    marginTop: 4,
  },
});

export default WeekCalendar;
