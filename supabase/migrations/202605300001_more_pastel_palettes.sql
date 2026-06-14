create table if not exists public.cosmetic_items (
  id text primary key,
  category text not null check (category in ('palette', 'avatar_frame', 'title', 'icon')),
  display_name text not null,
  description text not null default '',
  unlock_type text not null check (unlock_type in ('default', 'mmr', 'rank', 'achievement', 'tutor_grant', 'event')),
  unlock_value text,
  sort_order integer not null default 0,
  is_active boolean not null default true
);

insert into public.cosmetic_items
  (id, category, display_name, description, unlock_type, unlock_value, sort_order, is_active)
values
  ('palette_8', 'palette', 'Honeydew', 'Soft green, lemon cream, and warm honey pastels', 'mmr', '300', 8, true),
  ('palette_9', 'palette', 'Lilac', 'Lilac, blush, and sugared violet pastels', 'mmr', '900', 9, true),
  ('palette_10', 'palette', 'Seafoam', 'Seafoam, mint, and pale aqua pastels', 'mmr', '1200', 10, true),
  ('palette_11', 'palette', 'Peach', 'Peach, apricot, and soft rose pastels', 'mmr', '1800', 11, true),
  ('palette_12', 'palette', 'Moonstone', 'Cool blue-grey, pearl, and mist pastels', 'mmr', '2400', 12, true),
  ('palette_13', 'palette', 'Rosewater', 'Rose, petal pink, and soft berry pastels', 'mmr', '2800', 13, true),
  ('palette_14', 'palette', 'Meadow', 'Fresh green, clover, and spring yellow pastels', 'mmr', '3200', 14, true),
  ('palette_15', 'palette', 'Twilight', 'Periwinkle, mauve, and evening rose pastels', 'mmr', '4000', 15, true)
on conflict (id) do update set
  category = excluded.category,
  display_name = excluded.display_name,
  description = excluded.description,
  unlock_type = excluded.unlock_type,
  unlock_value = excluded.unlock_value,
  sort_order = excluded.sort_order,
  is_active = excluded.is_active;
