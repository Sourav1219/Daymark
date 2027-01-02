import type { MetadataRoute } from "next"

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = process.env.BETTER_AUTH_URL || "https://traketo.com"
  const lastModified = new Date("2027-01-02T00:00:00.000Z")

  return [
    {
      changeFrequency: "daily",
      lastModified,
      priority: 1.0,
      url: `${baseUrl}/sign-in`,
    },
    {
      changeFrequency: "weekly",
      lastModified,
      priority: 0.9,
      url: `${baseUrl}/sign-up`,
    },
    {
      changeFrequency: "monthly",
      lastModified,
      priority: 0.8,
      url: `${baseUrl}/about`,
    },
    {
      changeFrequency: "monthly",
      lastModified,
      priority: 0.7,
      url: `${baseUrl}/contact`,
    },
    {
      changeFrequency: "monthly",
      lastModified,
      priority: 0.5,
      url: `${baseUrl}/privacy`,
    },
    {
      changeFrequency: "monthly",
      lastModified,
      priority: 0.5,
      url: `${baseUrl}/terms`,
    },
  ]
}
