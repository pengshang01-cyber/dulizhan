export function factoryVideo(id?: string | null) {
  if (!id || !/^[\w-]{11}$/.test(id)) return;
  // 片名、发布日期和片长只属于这一条影片。后台换片后不沿用旧资料。
  const details =
    id === "UHhEucjlUIU"
      ? {
          name: "Baking Cup & Cupcake Liner Factory in China | Junbeili Factory Tour",
          duration: "PT1M29S",
          uploadDate: "2026-12-20T00:32:08-08:00",
        }
      : undefined;
  return {
    url: "https://www.youtube.com/watch?v=" + id,
    embedUrl: "https://www.youtube-nocookie.com/embed/" + id,
    details,
  };
}
