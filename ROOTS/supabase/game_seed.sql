-- Run only after replacing every clue placeholder with the exact supplied Tamil text.
-- Stage codes are generated inside Supabase and are never printed or returned to clients.
-- Keep any locally completed copy out of the public GitHub repository.

do $seed$
declare
  v_opening text := '{{CLUE_TEXT_STAGE_0}}';
  v_clues text[] := array[
    '{{CLUE_TEXT_STAGE_1}}',
    '{{CLUE_TEXT_STAGE_2}}',
    '{{CLUE_TEXT_STAGE_3}}',
    '{{CLUE_TEXT_STAGE_4}}',
    '{{CLUE_TEXT_STAGE_5}}',
    '{{CLUE_TEXT_STAGE_6}}',
    '{{CLUE_TEXT_STAGE_7}}'
  ];
  v_final_intro text := '{{CLUE_TEXT_FINAL_CHALLENGE_INTRO}}';
  v_locations text[] := array[
    'Library', 'Cycle Stand', 'Auditorium', 'Badminton Court',
    'Computer Lab', 'Water Tank', 'Flag Post'
  ];
  v_letters text[] := array['P', 'R', 'E', 'S', 'E', 'N', 'T'];
  v_codes text[] := array[]::text[];
  v_stage int;
  v_clue text;
  v_code text;
  v_bytes bytea;
  v_number bigint;
begin
  if v_opening like '{{%}}' or btrim(v_opening) = '' then
    raise exception 'Replace the stage 0 Tamil clue placeholder before running this seed.';
  end if;
  foreach v_clue in array v_clues loop
    if v_clue like '{{%}}' or btrim(v_clue) = '' then
      raise exception 'Replace every stage 1-7 Tamil clue placeholder before running this seed.';
    end if;
  end loop;
  if v_final_intro like '{{%}}' or btrim(v_final_intro) = '' then
    raise exception 'Replace the final challenge intro placeholder before running this seed.';
  end if;

  -- Retain any codes already seeded; reserve them so newly generated codes differ.
  for v_stage in 1..7 loop
    select code into v_code from public.game_stages where stage = v_stage;
    if v_code is not null then v_codes := array_append(v_codes, v_code); end if;
  end loop;

  insert into public.game_stages(stage, location, letter, code, clue_ta)
    values (0, 'Opening clue', null, null, v_opening)
    on conflict (stage) do update set clue_ta = excluded.clue_ta;

  for v_stage in 1..7 loop
    select code into v_code from public.game_stages where stage = v_stage;
    if v_code is null then
      loop
        v_bytes := gen_random_bytes(4);
        v_number := (
          get_byte(v_bytes, 0)::bigint * 16777216 +
          get_byte(v_bytes, 1)::bigint * 65536 +
          get_byte(v_bytes, 2)::bigint * 256 +
          get_byte(v_bytes, 3)::bigint
        ) % 10000;
        v_code := lpad(v_number::text, 4, '0');
        exit when not (v_code = any(v_codes));
      end loop;
      v_codes := array_append(v_codes, v_code);
    end if;

    insert into public.game_stages as existing(stage, location, letter, code, clue_ta)
    values (v_stage, v_locations[v_stage], v_letters[v_stage], v_code, v_clues[v_stage])
    on conflict (stage) do update set
      location = excluded.location,
      letter = excluded.letter,
      code = coalesce(existing.code, excluded.code),
      clue_ta = excluded.clue_ta;
  end loop;

  insert into public.game_final_settings(singleton, intro_ta)
  values (true, v_final_intro)
  on conflict (singleton) do update set intro_ta = excluded.intro_ta;
end
$seed$;
