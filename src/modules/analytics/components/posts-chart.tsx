"use client";

import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { DailyPosts } from "../domain/analytics";

/** Stacked bars per day; colours come from the theme variables so dark mode works. */
export function PostsChart({ data, labels }: { data: DailyPosts[]; labels: { facebook: string; instagram: string; failed: string } }) {
  return (
    <div className="h-64 w-full" role="img" aria-label={`${labels.facebook}, ${labels.instagram}, ${labels.failed}`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -16 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
          <XAxis dataKey="day" tickFormatter={(d: string) => d.slice(5)} stroke="var(--muted-foreground)" fontSize={12} />
          <YAxis allowDecimals={false} stroke="var(--muted-foreground)" fontSize={12} />
          <Tooltip contentStyle={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 8, color: "var(--foreground)" }} />
          <Legend />
          <Bar dataKey="facebook" name={labels.facebook} stackId="a" fill="var(--accent)" />
          <Bar dataKey="instagram" name={labels.instagram} stackId="a" fill="var(--muted-foreground)" />
          <Bar dataKey="failed" name={labels.failed} stackId="a" fill="var(--danger)" />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
