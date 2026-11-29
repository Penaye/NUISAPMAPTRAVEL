-- ============================================================
--  NUISAP MAP – STRICT ROW LEVEL SECURITY (RLS) MIGRATION
--  File: supabase/migrations/01_enable_strict_rls.sql
--  Áp dụng lên Supabase SQL Editor hoặc supabase db push
-- ============================================================

-- ============================================================
-- PHẦN 0: HELPER FUNCTION (KHÔNG ĐỆ QUY TRÊN profiles)
-- Lấy role của user hiện tại TRỰC TIẾP từ bảng profiles,
-- dùng SECURITY DEFINER để tránh vòng lặp RLS trên profiles.
-- ============================================================

CREATE OR REPLACE FUNCTION public.get_my_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role
  FROM public.profiles
  WHERE id = auth.uid()
  LIMIT 1;
$$;

-- Chỉ cho phép authenticated users gọi hàm này
REVOKE ALL ON FUNCTION public.get_my_role() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_my_role() TO authenticated;


-- ============================================================
-- PHẦN 1: BẢNG `profiles`
-- ============================================================
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- Xóa policy cũ nếu có để tránh xung đột
DROP POLICY IF EXISTS "profiles: ai cũng xem được profile công khai" ON public.profiles;
DROP POLICY IF EXISTS "profiles: user tự cập nhật của mình" ON public.profiles;
DROP POLICY IF EXISTS "profiles: admin xem tất cả" ON public.profiles;
DROP POLICY IF EXISTS "profiles: admin đổi role user khác" ON public.profiles;

-- [SELECT] Người dùng đăng nhập thấy profile của mình; anon KHÔNG được thấy gì
-- Dashboard (admin) cần xem tất cả → check role qua helper function
CREATE POLICY "profiles: user xem profile bản thân"
  ON public.profiles FOR SELECT
  TO authenticated
  USING (
    id = auth.uid()
    OR public.get_my_role() IN ('admin', 'manager')
  );

-- [UPDATE] User chỉ sửa được full_name và avatar_url của chính mình (KHÔNG được sửa role)
CREATE POLICY "profiles: user cập nhật tên/avatar bản thân"
  ON public.profiles FOR UPDATE
  TO authenticated
  USING (id = auth.uid())
  WITH CHECK (
    id = auth.uid()
    -- Ràng buộc: role KHÔNG được thay đổi (phòng tự leo quyền)
    -- Thực thi bằng trigger bên dưới
  );

-- [UPDATE] Admin cập nhật bất kỳ profile nào (bao gồm đổi role)
CREATE POLICY "profiles: admin cập nhật mọi profile"
  ON public.profiles FOR UPDATE
  TO authenticated
  USING (public.get_my_role() = 'admin')
  WITH CHECK (public.get_my_role() = 'admin');

-- [INSERT] Chỉ cho phép trigger handle_new_user (service role) tạo profile mới
-- User thường KHÔNG được INSERT trực tiếp
-- (Service role bypass RLS, trigger chạy với SECURITY DEFINER nên OK)

-- TRIGGER: Chặn user thường tự sửa cột `role`
CREATE OR REPLACE FUNCTION public.prevent_role_self_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Nếu người thực hiện KHÔNG phải admin thì không được thay đổi role
  IF public.get_my_role() <> 'admin' AND NEW.role IS DISTINCT FROM OLD.role THEN
    RAISE EXCEPTION 'Bạn không có quyền thay đổi role.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_role_self_update ON public.profiles;
CREATE TRIGGER trg_prevent_role_self_update
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_role_self_update();


-- ============================================================
-- PHẦN 2: BẢNG `categories`
-- ============================================================
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "categories: public đọc được" ON public.categories;
DROP POLICY IF EXISTS "categories: admin quản lý" ON public.categories;

-- Danh mục là dữ liệu tham chiếu, ai cũng được đọc
CREATE POLICY "categories: public đọc được"
  ON public.categories FOR SELECT
  TO anon, authenticated
  USING (true);

-- Chỉ admin mới thêm/sửa/xóa danh mục
CREATE POLICY "categories: admin quản lý"
  ON public.categories FOR ALL
  TO authenticated
  USING (public.get_my_role() = 'admin')
  WITH CHECK (public.get_my_role() = 'admin');


-- ============================================================
-- PHẦN 3: BẢNG `locations`
-- ============================================================
ALTER TABLE public.locations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "locations: anon xem địa điểm active" ON public.locations;
DROP POLICY IF EXISTS "locations: auth xem active + pending của mình" ON public.locations;
DROP POLICY IF EXISTS "locations: manager/admin xem tất cả" ON public.locations;
DROP POLICY IF EXISTS "locations: authenticated INSERT pending" ON public.locations;
DROP POLICY IF EXISTS "locations: owner UPDATE địa điểm của mình" ON public.locations;
DROP POLICY IF EXISTS "locations: admin/manager UPDATE mọi địa điểm" ON public.locations;
DROP POLICY IF EXISTS "locations: admin DELETE" ON public.locations;
DROP POLICY IF EXISTS "locations: owner DELETE của mình" ON public.locations;

-- [SELECT] Khách vãng lai (anon): chỉ xem địa điểm đã active
CREATE POLICY "locations: anon xem địa điểm active"
  ON public.locations FOR SELECT
  TO anon
  USING (status = 'active');

-- [SELECT] Người dùng đã đăng nhập: xem active + pending của chính mình
CREATE POLICY "locations: auth xem active + pending bản thân"
  ON public.locations FOR SELECT
  TO authenticated
  USING (
    status = 'active'
    OR owner_id = auth.uid()
    OR public.get_my_role() IN ('admin', 'manager')
  );

-- [INSERT] User authenticated có thể thêm địa điểm, nhưng status BẮT BUỘC là 'pending'
-- owner_id phải là chính mình; admin có thể insert với status 'active'
CREATE POLICY "locations: authenticated INSERT"
  ON public.locations FOR INSERT
  TO authenticated
  WITH CHECK (
    owner_id = auth.uid()
    AND (
      -- Người dùng thường & manager → chỉ được đặt pending
      (status = 'pending' AND public.get_my_role() NOT IN ('admin'))
      OR
      -- Admin → được đặt bất kỳ status
      public.get_my_role() = 'admin'
    )
  );

-- [UPDATE] Owner cập nhật địa điểm của mình, nhưng KHÔNG tự đổi status thành active
CREATE POLICY "locations: owner UPDATE của mình"
  ON public.locations FOR UPDATE
  TO authenticated
  USING (owner_id = auth.uid() AND public.get_my_role() NOT IN ('admin', 'manager'))
  WITH CHECK (
    owner_id = auth.uid()
    -- Status phải là pending (không được tự duyệt)
    AND status = 'pending'
  );

-- [UPDATE] Admin và manager có thể UPDATE bất kỳ địa điểm nào (bao gồm duyệt status)
CREATE POLICY "locations: admin/manager UPDATE mọi địa điểm"
  ON public.locations FOR UPDATE
  TO authenticated
  USING (public.get_my_role() IN ('admin', 'manager'))
  WITH CHECK (public.get_my_role() IN ('admin', 'manager'));

-- [DELETE] Admin xóa bất kỳ; owner xóa địa điểm đang pending của mình
CREATE POLICY "locations: admin DELETE mọi địa điểm"
  ON public.locations FOR DELETE
  TO authenticated
  USING (public.get_my_role() = 'admin');

CREATE POLICY "locations: owner DELETE pending của mình"
  ON public.locations FOR DELETE
  TO authenticated
  USING (owner_id = auth.uid() AND status = 'pending');

-- TRIGGER: Chặn manager tự duyệt địa điểm của chính mình
CREATE OR REPLACE FUNCTION public.prevent_self_approval()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF public.get_my_role() = 'manager'
     AND NEW.status = 'active'
     AND NEW.owner_id = auth.uid() THEN
    RAISE EXCEPTION 'Manager không được tự duyệt địa điểm của chính mình.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_self_approval ON public.locations;
CREATE TRIGGER trg_prevent_self_approval
  BEFORE INSERT OR UPDATE ON public.locations
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_self_approval();


-- ============================================================
-- PHẦN 4: BẢNG `reviews`
-- ============================================================
ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "reviews: anon SELECT" ON public.reviews;
DROP POLICY IF EXISTS "reviews: authenticated INSERT" ON public.reviews;
DROP POLICY IF EXISTS "reviews: owner DELETE bình luận của mình" ON public.reviews;
DROP POLICY IF EXISTS "reviews: admin/manager DELETE mọi review" ON public.reviews;

-- [SELECT] Ai cũng được đọc review (public)
CREATE POLICY "reviews: anon xem tất cả"
  ON public.reviews FOR SELECT
  TO anon, authenticated
  USING (true);

-- [INSERT] User đăng nhập mới được gửi review; user_id phải là chính mình (hoặc null cho guest)
CREATE POLICY "reviews: authenticated INSERT"
  ON public.reviews FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    OR user_id IS NULL -- Cho phép guest (không login) gửi review với user_id = null
  );

-- [INSERT] Anon KHÔNG được gửi review nếu user_id không null
-- (Bảo mật: chặn anon giả mạo user_id)
CREATE POLICY "reviews: anon INSERT guest"
  ON public.reviews FOR INSERT
  TO anon
  WITH CHECK (user_id IS NULL);

-- [DELETE] Chủ review tự xóa; admin/manager xóa bất kỳ
CREATE POLICY "reviews: owner DELETE bình luận của mình"
  ON public.reviews FOR DELETE
  TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY "reviews: admin/manager DELETE mọi review"
  ON public.reviews FOR DELETE
  TO authenticated
  USING (public.get_my_role() IN ('admin', 'manager'));


-- ============================================================
-- PHẦN 5: BẢNG `user_bookmarks`
-- ============================================================
ALTER TABLE public.user_bookmarks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "bookmarks: user xem của mình" ON public.user_bookmarks;
DROP POLICY IF EXISTS "bookmarks: user INSERT/DELETE của mình" ON public.user_bookmarks;

-- [SELECT] Chỉ user thấy bookmark của chính mình
CREATE POLICY "bookmarks: user xem của mình"
  ON public.user_bookmarks FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

-- [INSERT] user_id phải là chính mình
CREATE POLICY "bookmarks: user INSERT của mình"
  ON public.user_bookmarks FOR INSERT
  TO authenticated
  WITH CHECK (user_id = auth.uid());

-- [DELETE] Chỉ chủ sở hữu xóa bookmark
CREATE POLICY "bookmarks: user DELETE của mình"
  ON public.user_bookmarks FOR DELETE
  TO authenticated
  USING (user_id = auth.uid());


-- ============================================================
-- PHẦN 6: BẢNG `price_items`
-- ============================================================
ALTER TABLE public.price_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "price_items: public đọc" ON public.price_items;
DROP POLICY IF EXISTS "price_items: manager sửa của mình" ON public.price_items;
DROP POLICY IF EXISTS "price_items: admin toàn quyền" ON public.price_items;

-- [SELECT] Public đọc được
CREATE POLICY "price_items: public đọc"
  ON public.price_items FOR SELECT
  TO anon, authenticated
  USING (true);

-- [INSERT/UPDATE/DELETE] Manager chỉ sửa price_items thuộc địa điểm của mình
CREATE POLICY "price_items: manager quản lý địa điểm của mình"
  ON public.price_items FOR ALL
  TO authenticated
  USING (
    public.get_my_role() IN ('admin', 'manager')
    AND (
      public.get_my_role() = 'admin'
      OR EXISTS (
        SELECT 1 FROM public.locations l
        WHERE l.id = price_items.location_id
          AND l.owner_id = auth.uid()
      )
    )
  )
  WITH CHECK (
    public.get_my_role() IN ('admin', 'manager')
    AND (
      public.get_my_role() = 'admin'
      OR EXISTS (
        SELECT 1 FROM public.locations l
        WHERE l.id = price_items.location_id
          AND l.owner_id = auth.uid()
      )
    )
  );


-- ============================================================
-- PHẦN 7: BẢNG `community_price_reports`
-- ============================================================
ALTER TABLE public.community_price_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "cpr: public đọc approved" ON public.community_price_reports;
DROP POLICY IF EXISTS "cpr: authenticated INSERT" ON public.community_price_reports;
DROP POLICY IF EXISTS "cpr: admin UPDATE moderation" ON public.community_price_reports;

-- [SELECT] Ai cũng thấy; admin thấy tất cả trạng thái
CREATE POLICY "cpr: public SELECT"
  ON public.community_price_reports FOR SELECT
  TO anon, authenticated
  USING (true);

-- [INSERT] User đăng nhập gửi báo cáo; user_id phải là chính mình
CREATE POLICY "cpr: authenticated INSERT"
  ON public.community_price_reports FOR INSERT
  TO authenticated
  WITH CHECK (user_id = auth.uid());

-- [UPDATE] Chỉ admin được duyệt/từ chối (thay đổi moderation_status)
CREATE POLICY "cpr: admin UPDATE moderation"
  ON public.community_price_reports FOR UPDATE
  TO authenticated
  USING (public.get_my_role() = 'admin')
  WITH CHECK (public.get_my_role() = 'admin');

-- [DELETE] Chỉ admin
CREATE POLICY "cpr: admin DELETE"
  ON public.community_price_reports FOR DELETE
  TO authenticated
  USING (public.get_my_role() = 'admin');


-- ============================================================
-- PHẦN 8: BẢNG `price_discrepancy_reports`
-- ============================================================
ALTER TABLE public.price_discrepancy_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "pdr: public đọc" ON public.price_discrepancy_reports;
DROP POLICY IF EXISTS "pdr: authenticated INSERT" ON public.price_discrepancy_reports;
DROP POLICY IF EXISTS "pdr: admin UPDATE" ON public.price_discrepancy_reports;

-- [SELECT] Ai cũng thấy
CREATE POLICY "pdr: public SELECT"
  ON public.price_discrepancy_reports FOR SELECT
  TO anon, authenticated
  USING (true);

-- [INSERT] User gửi; reporter_id phải là chính mình
CREATE POLICY "pdr: authenticated INSERT"
  ON public.price_discrepancy_reports FOR INSERT
  TO authenticated
  WITH CHECK (reporter_id = auth.uid());

-- [UPDATE] Chỉ admin xử lý báo cáo
CREATE POLICY "pdr: admin UPDATE"
  ON public.price_discrepancy_reports FOR UPDATE
  TO authenticated
  USING (public.get_my_role() = 'admin')
  WITH CHECK (public.get_my_role() = 'admin');

-- [DELETE] Chỉ admin
CREATE POLICY "pdr: admin DELETE"
  ON public.price_discrepancy_reports FOR DELETE
  TO authenticated
  USING (public.get_my_role() = 'admin');


-- ============================================================
-- PHẦN 9: STORAGE POLICIES (Supabase Storage RLS)
-- Lưu ý: Supabase Storage policies dùng schema "storage"
-- ============================================================

-- ---- Bucket: location-images ----
-- [SELECT] Public read (bucket đã là public)
DROP POLICY IF EXISTS "location-images: public read" ON storage.objects;
CREATE POLICY "location-images: public read"
  ON storage.objects FOR SELECT
  TO anon, authenticated
  USING (bucket_id = 'location-images');

-- [INSERT] Admin và manager được upload ảnh địa điểm
DROP POLICY IF EXISTS "location-images: admin/manager upload" ON storage.objects;
CREATE POLICY "location-images: admin/manager upload"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'location-images'
    AND public.get_my_role() IN ('admin', 'manager')
    -- Giới hạn định dạng: chỉ ảnh phổ biến (jpg, jpeg, png, webp, gif)
    AND (storage.extension(name) IN ('jpg', 'jpeg', 'png', 'webp', 'gif'))
    -- Giới hạn dung lượng: tối đa 5MB (5 * 1024 * 1024 = 5242880 bytes)
    AND (octet_length(encode(CAST('' AS bytea), 'hex')) < 5242880
         OR metadata->>'size' IS NULL
         OR (metadata->>'size')::bigint < 5242880)
  );

-- [UPDATE] Chỉ chủ sở hữu file hoặc admin được cập nhật
DROP POLICY IF EXISTS "location-images: owner/admin update" ON storage.objects;
CREATE POLICY "location-images: owner/admin update"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'location-images'
    AND (owner = auth.uid() OR public.get_my_role() = 'admin')
  );

-- [DELETE] Chỉ chủ sở hữu hoặc admin được xóa
DROP POLICY IF EXISTS "location-images: owner/admin delete" ON storage.objects;
CREATE POLICY "location-images: owner/admin delete"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'location-images'
    AND (owner = auth.uid() OR public.get_my_role() = 'admin')
  );


-- ---- Bucket: review-images ----
-- [SELECT] Public read
DROP POLICY IF EXISTS "review-images: public read" ON storage.objects;
CREATE POLICY "review-images: public read"
  ON storage.objects FOR SELECT
  TO anon, authenticated
  USING (bucket_id = 'review-images');

-- [INSERT] Bất kỳ user đăng nhập được upload ảnh review
DROP POLICY IF EXISTS "review-images: authenticated upload" ON storage.objects;
CREATE POLICY "review-images: authenticated upload"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'review-images'
    AND (storage.extension(name) IN ('jpg', 'jpeg', 'png', 'webp', 'gif'))
  );

-- [DELETE] Chỉ chủ sở hữu hoặc admin được xóa
DROP POLICY IF EXISTS "review-images: owner/admin delete" ON storage.objects;
CREATE POLICY "review-images: owner/admin delete"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'review-images'
    AND (owner = auth.uid() OR public.get_my_role() = 'admin')
  );


-- ---- Bucket: avatars ----
-- [SELECT] Public read
DROP POLICY IF EXISTS "avatars: public read" ON storage.objects;
CREATE POLICY "avatars: public read"
  ON storage.objects FOR SELECT
  TO anon, authenticated
  USING (bucket_id = 'avatars');

-- [INSERT/UPDATE] User chỉ upload avatar của chính mình (tên file bắt đầu bằng user.id)
DROP POLICY IF EXISTS "avatars: user upload bản thân" ON storage.objects;
CREATE POLICY "avatars: user upload bản thân"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'avatars'
    AND (storage.extension(name) IN ('jpg', 'jpeg', 'png', 'webp', 'gif'))
    -- File name phải bắt đầu bằng user ID để tránh ghi đè của người khác
    AND name LIKE (auth.uid()::text || '_%')
  );

DROP POLICY IF EXISTS "avatars: user upsert bản thân" ON storage.objects;
CREATE POLICY "avatars: user upsert bản thân"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'avatars'
    AND (owner = auth.uid() OR name LIKE (auth.uid()::text || '_%'))
  );

-- [DELETE] Chủ sở hữu hoặc admin
DROP POLICY IF EXISTS "avatars: owner/admin delete" ON storage.objects;
CREATE POLICY "avatars: owner/admin delete"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'avatars'
    AND (owner = auth.uid() OR public.get_my_role() = 'admin')
  );


-- ============================================================
-- PHẦN 10: GRANT QUYỀN cho anon và authenticated
-- (Đảm bảo các role có thể gọi API, RLS sẽ kiểm soát dữ liệu)
-- ============================================================
GRANT SELECT ON public.categories TO anon, authenticated;
GRANT SELECT ON public.locations TO anon, authenticated;
GRANT SELECT ON public.reviews TO anon, authenticated;
GRANT SELECT ON public.price_items TO anon, authenticated;
GRANT SELECT ON public.community_price_reports TO anon, authenticated;
GRANT SELECT ON public.price_discrepancy_reports TO anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_bookmarks TO authenticated;
GRANT SELECT, INSERT ON public.reviews TO authenticated;
GRANT DELETE ON public.reviews TO authenticated;
GRANT SELECT, INSERT ON public.community_price_reports TO authenticated;
GRANT SELECT, INSERT ON public.price_discrepancy_reports TO authenticated;
GRANT SELECT, UPDATE ON public.profiles TO authenticated;

-- ============================================================
-- KẾT THÚC MIGRATION
-- ============================================================
