-- 字段去掉 legacy 前缀：Prisma 的 @map 本就让列名为 contentMarkdown / contentHtml，
-- 这里只需把 search_text 改为驼峰；其余列名不变。
ALTER TABLE "Article" RENAME COLUMN "search_text" TO "searchText";
