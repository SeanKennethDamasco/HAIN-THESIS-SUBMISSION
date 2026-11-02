import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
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

  // Black pill behind the selected day — slides to the new day on tap.
  const selectedIndex = days.findIndex(
    (day) => format(day, "yyyy-MM-dd") === format(selectedDate, "yyyy-MM-dd"),
  );
  const todayKey = format(new Date(), "yyyy-MM-dd");
  const pillX = useRef(new Animated.Value(0)).current;
  const pillPlaced = useRef(false);
  useEffect(() => {
    if (dayWidth === 0 || selectedIndex < 0) return;
    const x = selectedIndex * dayWidth + PILL_INSET;
    if (!pillPlaced.current) {
      pillX.setValue(x);
      pillPlaced.current = true;
      return;
    }
    Animated.spring(pillX, {
      toValue: x,
      useNativeDriver: true,
      damping: 18,
      stiffness: 220,
      mass: 0.8,
    }).start();
  }, [dayWidth, selectedIndex, pillX]);

  // Show the selected day's week. Also re-run once the strip's content is
  // laid out: a scrollTo before that is ignored, which left the strip on the
  // month's first week instead of today.
  const scrollToSelectedWeek = () => {
    if (dayWidth === 0 || visibleWeekStartIndex < 0) return;
    scrollRef.current?.scrollTo({
      x: Math.max(0, visibleWeekStartIndex * dayWidth),
      animated: false,
    });
  };
  useEffect(scrollToSelectedWeek, [dayWidth, visibleWeekStartIndex]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <View
      onLayout={(event) => setContainerWidth(event.nativeEvent.layout.width - STRIP_PAD * 2)}
    >
      <View style={styles.monthHeader}>
        <Text style={styles.monthLabel}>
          {format(selectedDate, "MMMM yyyy")}
        </Text>
      </View>
      <View style={styles.stripBg}>
      <ScrollView
        ref={scrollRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        snapToInterval={dayWidth * 7}
        onContentSizeChange={scrollToSelectedWeek}
        disableIntervalMomentum
        decelerationRate="fast"
        contentContainerStyle={styles.monthRow}
      >
        {/* Layer 1: a mint card for every day */}
        {dayWidth > 0 &&
          days.map((day, i) => {
            const inMonth = format(day, "yyyy-MM") === format(selectedDate, "yyyy-MM");
            return (
              <View
                key={`bg-${day.toString()}`}
                pointerEvents="none"
                style={[
                  styles.tileBg,
                  { left: i * dayWidth + PILL_INSET, width: dayWidth - PILL_INSET * 2 },
                  !inMonth && { opacity: 0.35 },
                ]}
              />
            );
          })}
        {/* Layer 2: the raised white card, sliding to the selected day */}
        {dayWidth > 0 && selectedIndex >= 0 && (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.selectedCard,
              { width: dayWidth - PILL_INSET * 2, transform: [{ translateX: pillX }] },
            ]}
          />
        )}
        {days.map((day) => {
          const key = format(day, "yyyy-MM-dd");
          const isSelected = key === format(selectedDate, "yyyy-MM-dd");
          const isMarked = markedDates.includes(key);
          const isCurrentMonth =
            format(day, "yyyy-MM") === format(selectedDate, "yyyy-MM");

          return (
            <TouchableOpacity
              key={day.toString()}
              activeOpacity={0.8}
              style={[
                styles.dayCell,
                dayWidth > 0 && { width: dayWidth },
                !isCurrentMonth && styles.outsideMonthContainer,
              ]}
              onPress={() => isCurrentMonth && onSelectDate(day)}
              disabled={!isCurrentMonth}
            >
              {/* Layer 3: the date + weekday */}
              <View style={styles.dayCard}>
                <Text style={[styles.dateNumber, isSelected && styles.dateSelected, !isCurrentMonth && styles.outsideMonthText]}>
                  {format(day, "d")}
                </Text>
                <Text
                  style={[styles.weekday, isSelected && styles.weekdaySelected]}
                  numberOfLines={1}
                >
                  {format(day, "EEE")}
                </Text>
                <View style={[styles.dot, isSelected && styles.dotSelected, !isMarked && { opacity: 0 }]} />
              </View>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
      </View>
    </View>
  );
};

const PILL_INSET = 3;
const INK = "#111111";
const CARD_H = 66;
const STRIP_PAD = 6;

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
    fontWeight: "800",
    color: INK,
    letterSpacing: -0.3,
  },
  weekPill: {
    backgroundColor: "#ffffff",
    borderWidth: 1.5,
    borderColor: INK,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  weekPillText: {
    fontSize: 12.5,
    fontWeight: "700",
    color: INK,
  },
  // Soft grey panel behind the day cards (as in the reference).
  stripBg: {
    backgroundColor: "#252525",
    borderRadius: 20,
    padding: STRIP_PAD,
  },
  monthRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    paddingVertical: 6,
  },
  // Raised white card that slides to the selected day.
  selectedCard: {
    position: "absolute",
    left: 0,
    top: 6,
    height: CARD_H,
    borderRadius: 16,
    backgroundColor: "#2D5A45", // same dark green as the active tab
    shadowColor: "#0f172a",
    shadowOpacity: 0.06,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
  },
  tileBg: {
    position: "absolute",
    top: 6,
    height: CARD_H,
    borderRadius: 16,
    backgroundColor: "#ECEFF1",
  },
  dayCell: {
    alignItems: "center",
  },
  dayCard: {
    width: "100%",
    height: CARD_H,
    alignItems: "center",
    justifyContent: "center",
  },
  outsideMonthContainer: {
    opacity: 0.3,
  },
  dateNumber: {
    fontSize: 21,
    fontWeight: "400",
    color: "#1f2328",
    textAlign: "center",
  },
  weekday: {
    fontSize: 11.5,
    fontWeight: "400",
    color: "#5b6168",
    textAlign: "center",
    marginTop: 2,
  },
  weekdaySelected: {
    color: "rgba(255,255,255,0.8)",
  },
  dateSelected: {
    color: "#ffffff",
    fontWeight: "600",
  },
  dotSelected: {
    backgroundColor: "#ffffff",
  },
  outsideMonthText: {
    color: "#9ca3af",
  },
  dot: {
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: INK,
    alignSelf: "center",
    marginTop: 4,
  },
});

export default WeekCalendar;
