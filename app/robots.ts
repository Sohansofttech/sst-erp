import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: [
          "/api/",
          "/super-admin/",
          "/institution/",
          "/student/",
          "/teacher/",
          "/parent/",
        ],
      },
    ],
    sitemap: "https://ssterp.in/sitemap.xml",
  };
}
