import Ionicons from "@expo/vector-icons/Ionicons";
import React, { useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { DateField } from "../components/DateField";
import { Button, Card, Chip, Dim, Masthead, SectionHead, Segmented, Sheet, useTheme, useUi } from "../components/ui";
import { TYPE_ICONS, WEEKDAYS_SHORT, ymd, sortedTypes } from "../lib/model";
import { applyRosterPattern, clearRoster, ensurePatternShape, patternHasContent, restampPattern } from "../lib/roster";
import { useStore } from "../lib/store";
import { useTypesById } from "./CalendarScreen";
import { FREE_FILL_MONTHS, usePremium } from "../lib/premium";

const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
type Months = "3" | "6" | "12" | "24";

export function RosterScreen() {
  const t = useTheme();
  const { data, update } = useStore();
  const { dialog, toast } = useUi();
  const { locked, openPaywall } = usePremium();
  const typesById = useTypesById();
  const [rowW, setRowW] = useState(0);
  const [cell, setCell] = useState<{ w: number; d: number } | null>(null);
  const [start, setStart] = useState(ymd(new Date()));
  const [months, setMonths] = useState<Months>("12");
  const [wand, setWand] = useState(false);
  const [wandType, setWandType] = useState<string | null>(null);
  const stamped = !!(data.roster.stamp && data.roster.stamp.start);
  const changed = useRef(false);
  // once you're done editing, say the filled calendar followed the pattern changes
  const doneEditing = () => { if (changed.current && stamped) toast("Calendar updated"); changed.current = false; };

  const pattern = useMemo(() => {
    const copy = JSON.parse(JSON.stringify(data));
    ensurePatternShape(copy);
    return copy.roster.pattern as string[][][];
  }, [data]);
  const weeks = pattern.length;

  function setWeeks(n: number) {
    n = Math.max(1, Math.min(52, n));
    if (n === weeks) return;
    const apply = () => {
      update((d, tomb) => { d.roster.weeks = n; ensurePatternShape(d); d.roster.updatedAt = Date.now(); restampPattern(d, typesById, tomb); });
      if (stamped) toast("Calendar updated");
    };
    const losing = pattern.slice(n).some((w) => w.some((day) => day && day.length));
    if (!losing) { apply(); return; }
    dialog({
      title: "Shorten the rotation?",
      message: "Weeks " + (n + 1) + "–" + weeks + " have shifts in them. Shortening to " + n + (n === 1 ? " week" : " weeks") + " removes them.",
      confirm: "Shorten", danger: true, onConfirm: apply,
    });
  }

  // Sets a pattern day and, once the calendar has been filled, updates those dates too.
  function setDay(w: number, di: number, change: (day: string[]) => void) {
    update((d, tomb) => {
      ensurePatternShape(d);
      change(d.roster.pattern[w][di]);
      d.roster.updatedAt = Date.now();
      restampPattern(d, typesById, tomb, [{ w, d: di }]);
    });
    changed.current = true;
  }

  function toggle(typeId: string) {
    if (!cell) return;
    setDay(cell.w, cell.d, (day) => {
      const i = day.indexOf(typeId);
      if (i === -1) day.push(typeId); else day.splice(i, 1);
    });
  }

  // Wand: tapping a day sets it to the chosen type; tapping it again clears it.
  function wandTap(w: number, di: number) {
    if (!wandType) { toast("Pick a shift type first"); return; }
    const day = pattern[w][di];
    const same = day.length === 1 && day[0] === wandType;
    setDay(w, di, (cur) => { cur.splice(0, cur.length); if (!same) cur.push(wandType); });
  }

  function endWand() {
    setWand(false); setWandType(null); doneEditing();
  }

  function fill() {
    if (locked && +months > FREE_FILL_MONTHS) { openPaywall("The free version fills " + FREE_FILL_MONTHS + " months ahead. Premium fills up to 2 years."); return; }
    if (!patternHasContent(data)) { toast("Assign shifts to the pattern first"); return; }
    dialog({
      title: "Fill the calendar?",
      message: "This fills the calendar with your repeating pattern from " + start + " for " + months + " months, replacing the regular shifts already on those dates.\n\nDays you've changed by hand (overtime or excess, shift notes, swaps or leave) are left as they are, and personal entries are kept.",
      confirm: "Fill calendar",
      onConfirm: () => {
        let filled = 0;
        update((d, tomb) => { filled = applyRosterPattern(d, typesById, start, +months, tomb); }, { forceBackup: true });
        toast("Filled " + filled + " days from the pattern");
      },
    });
  }

  function clear() {
    dialog({
      title: "Clear the roster?",
      message: "This removes the shifts on your calendar from " + start + " onwards. Days you've changed by hand (overtime or excess, shift notes, swaps or leave) and personal entries are kept.",
      confirm: "Clear Roster", danger: true,
      onConfirm: () => {
        let n = 0;
        update((d, tomb) => { n = clearRoster(d, typesById, start, tomb); }, { forceBackup: true });
        toast(n ? "Cleared " + n + (n === 1 ? " day" : " days") : "No roster shifts from that date");
      },
    });
  }

  const current = cell ? pattern[cell.w][cell.d] : [];
  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 90 }}>
        <Masthead title="Roster Pattern" sub={weeks + (weeks === 1 ? " week rotation" : " week rotation")} />
        <View style={{ paddingHorizontal: 16, paddingTop: 16 }}>
        <Card>
          <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 12 }}>
            <Text style={{ flex: 1, color: t.text, fontSize: 15 }}>Rotation Length</Text>
            <Stepper value={weeks} onChange={setWeeks} onTapValue={() => dialog({
              title: "Rotation length", message: "How many weeks before the pattern repeats? (1–52)",
              input: { value: String(weeks), keyboard: "decimal-pad" }, confirm: "Update",
              onConfirm: (v) => { const n = parseInt(v, 10); if (n) setWeeks(n); },
            })} />
          </View>
          <View onLayout={(e) => setRowW(e.nativeEvent.layout.width)} style={{ flexDirection: "row", marginBottom: 4 }}>
            <View style={{ width: 30 }} />
            {WEEKDAYS_SHORT.map((w) => <Text key={w} style={{ flex: 1, textAlign: "center", fontSize: 10, fontWeight: "700", color: t.textFaint }}>{w.toUpperCase()}</Text>)}
          </View>
          {pattern.map((week, wi) => (
            <View key={wi} style={{ flexDirection: "row", alignItems: "stretch", marginBottom: 3 }}>
              <Text style={{ width: 30, fontSize: 11, fontWeight: "700", color: t.textDim, alignSelf: "center" }}>W{wi + 1}</Text>
              {week.map((ids, di) => (
                <Pressable key={di} accessibilityRole="button" accessibilityLabel={"Week " + (wi + 1) + " " + DAY_NAMES[di]} onPress={() => (wand ? wandTap(wi, di) : setCell({ w: wi, d: di }))}
                  style={({ pressed }) => ({ flex: 1, minHeight: 40, margin: 1.5, borderRadius: 7, padding: 2, gap: 2, backgroundColor: t.surface2, opacity: pressed ? 0.6 : 1, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border })}>
                  {ids.slice(0, 2).map((id) => {
                    const ty = typesById[id];
                    if (!ty) return null;
                    // the type's icon when it has one, otherwise its whole name sized to fit the cell
                    const icon = ty.icon && (TYPE_ICONS as readonly string[]).includes(ty.icon) ? ty.icon : null;
                    const room = rowW ? (rowW - 30) / 7 - 3 - 4 - 4 - 2 : 30;
                    const size = Math.max(6, Math.min(9, room / (Math.max(1, ty.name.length) * 0.62)));
                    return (
                      <View key={id} style={{ backgroundColor: ty.color, borderRadius: 4, paddingHorizontal: 2, paddingVertical: icon ? 2 : 0, alignItems: "center" }}>
                        {icon ? <Ionicons name={icon as any} size={13} color={ty.ink} accessibilityLabel={ty.name} />
                          : <Text numberOfLines={1} style={{ color: ty.ink, fontSize: size, lineHeight: Math.ceil(size * 1.35), fontWeight: "700" }}>{ty.name}</Text>}
                      </View>
                    );
                  })}
                  {ids.length > 2 ? <Text style={{ fontSize: 9, color: t.textDim }}>+{ids.length - 2}</Text> : null}
                </Pressable>
              ))}
            </View>
          ))}
        </Card>

        <SectionHead title="Stamp Onto Calendar" />
        <Card>
          <DateField label="Start date" value={start} onChange={setStart} />
          <Text style={{ fontSize: 13, color: t.textDim, marginBottom: 8, fontWeight: "600" }}>Repeat for</Text>
          <Segmented<Months> value={months} onChange={setMonths}
            options={[{ value: "3", label: "3 mo" }, { value: "6", label: "6 mo" }, { value: "12", label: "1 yr" }, { value: "24", label: "2 yrs" }]} />
          <Button style={{ marginTop: 14 }} title="Fill Calendar from Pattern" onPress={fill} />
          <Button small kind="outlineDanger" style={{ marginTop: 10 }} title="Clear Roster" onPress={clear} />
        </Card>
        </View>
      </ScrollView>

      {wand ? (
        <View style={{ backgroundColor: t.surface, borderTopWidth: 0.5, borderTopColor: t.border, paddingTop: 10, paddingBottom: 10 }}>
          <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, marginBottom: 8 }}>
            <Text style={{ flex: 1, color: t.textDim, fontSize: 13 }}>
              {wandType ? "Tap days to set or clear this shift" : "Choose a shift type, then tap days"}
            </Text>
            <Pressable accessibilityRole="button" onPress={endWand} hitSlop={8}><Text style={{ color: t.accent, fontWeight: "800" }}>Done</Text></Pressable>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }}>
            {sortedTypes(data.types).map((ty) => (
              <Chip key={ty.id} label={ty.name} color={wandType === ty.id ? ty.color : t.surface2} ink={wandType === ty.id ? ty.ink : t.text} onPress={() => setWandType(ty.id)} />
            ))}
          </ScrollView>
        </View>
      ) : (
        <Pressable accessibilityRole="button" accessibilityLabel="Fill pattern days quickly" onPress={() => {
          if (!data.types.length) { toast("Add a shift type on the Types tab first"); return; }
          setWand(true); setWandType(null);
        }}
          style={({ pressed }) => ({ position: "absolute", right: 16, bottom: 16, width: 52, height: 52, borderRadius: 26, backgroundColor: t.accent,
            alignItems: "center", justifyContent: "center", opacity: pressed ? 0.85 : 1, shadowColor: "#000", shadowOpacity: 0.25, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 5 })}>
          <Ionicons name="color-wand-outline" size={24} color={t.accentInk} />
        </Pressable>
      )}

      <Sheet visible={!!cell} onClose={() => { setCell(null); doneEditing(); }} title={cell ? "Week " + (cell.w + 1) + " · " + DAY_NAMES[cell.d] : ""}>
        {data.types.length ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {sortedTypes(data.types).map((ty) => {
              const on = current.indexOf(ty.id) !== -1;
              return <Chip key={ty.id} label={(on ? "✓ " : "") + ty.name} color={on ? ty.color : t.surface2} ink={on ? ty.ink : t.text} onPress={() => toggle(ty.id)} />;
            })}
          </View>
        ) : <Dim>No shift types yet. Add one from the Types tab first.</Dim>}
      </Sheet>
    </View>
  );
}

function Stepper({ value, onChange, onTapValue }: { value: number; onChange: (n: number) => void; onTapValue: () => void }) {
  const t = useTheme();
  const btn = (label: string, n: number, a11y: string) => (
    <Pressable accessibilityRole="button" accessibilityLabel={a11y} onPress={() => onChange(n)} hitSlop={6}
      style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: t.surface2, alignItems: "center", justifyContent: "center" }}>
      <Text style={{ color: t.text, fontSize: 18, fontWeight: "700" }}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
      {btn("−", value - 1, "Fewer weeks")}
      <Pressable accessibilityRole="button" accessibilityLabel="Set rotation length" onPress={onTapValue}>
        <Text style={{ color: t.text, fontWeight: "700", fontSize: 15, minWidth: 58, textAlign: "center" }}>{value} {value === 1 ? "week" : "weeks"}</Text>
      </Pressable>
      {btn("+", value + 1, "More weeks")}
    </View>
  );
}
