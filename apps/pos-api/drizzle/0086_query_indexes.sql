CREATE INDEX "sale_lines_tenant_sale_idx" ON "pos"."sale_lines" USING btree ("tenant_id","sale_id");--> statement-breakpoint
CREATE INDEX "sale_lines_tenant_product_idx" ON "pos"."sale_lines" USING btree ("tenant_id","product_id");--> statement-breakpoint
CREATE INDEX "sales_tenant_shift_idx" ON "pos"."sales" USING btree ("tenant_id","shift_id");--> statement-breakpoint
CREATE INDEX "sales_tenant_member_idx" ON "pos"."sales" USING btree ("tenant_id","member_id") WHERE "pos"."sales"."member_id" is not null;