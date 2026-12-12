import { createFileRoute } from "@tanstack/react-router";
import Waveshare from "@/components/Waveshare";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Waveshare — share and play music" },
      { name: "description", content: "Browse and play songs, albums and artist profiles. Artists upload audio and music videos with synced lyrics." },
      { property: "og:title", content: "Waveshare — share and play music" },
      { property: "og:description", content: "Browse and play songs, albums and artist profiles. Artists upload audio and music videos with synced lyrics." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Waveshare,
});
