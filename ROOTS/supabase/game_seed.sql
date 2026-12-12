-- ROOTS treasure-hunt seed. Stage codes are generated in Postgres and never
-- returned by any player-facing function. Do not publish generated codes.
-- Route index order: Library → Cycle Stand → Ball Badminton → Computer Lab
-- → Flag Post → Water Tank → Auditorium → Library.

do $seed$
declare
  v_locations text[] := array[
    'Library', 'Cycle Stand', 'Ball Badminton Court', 'Computer Lab',
    'Flag Post', 'Water Tank', 'Auditorium'
  ];
  v_letters text[] := array['P', 'R', 'S', 'E', 'T', 'N', 'E'];
  v_opening_clues text[] := array[
    $ta$அமைதியாக இருக்கும் ஓர் இடம்.
ஆனால் ஆயிரம் கதைகள் பேசும்.

பக்கங்கள் பல உண்டு;
புதிய உலகங்கள் பல உண்டு.

புத்தகங்கள் காத்திருக்கும் அந்த இடம் எது?$ta$,
    $ta$கால்கள் இல்லாமல் பயணிக்க உதவுவான்.
சிறகுகள் இல்லாமல் வேகமாகச் செல்வான்.

ஓய்வெடுக்கும் நேரத்தில் மட்டும்
பல நண்பர்களுடன் ஒன்றாக நிற்பான்.

அவன் காத்திருக்கும் இடம் எது?$ta$,
    $ta$கிரிக்கெட்டிலும் மட்டை உண்டு; இங்கும் மட்டை உண்டு.

ஆனால் இங்கே நடுவில் ஒரு வலை உண்டு.

இரு அணிகள், ஐந்து வீரர்கள்.
கையில் மட்டை; காற்றில் பயணிப்பது சிறிய பந்து!

நாம் தேடும் அந்த விளையாட்டு நடைபெறும் இடம் எது?$ta$,
    $ta$இரண்டு எண்களை மட்டுமே அடிப்படையாகக் கொண்டு இயங்குகிறது.

ஆனால் கணக்கிடவும், படம் வரையவும், விளையாடவும், உலகத்துடன் இணையவும் உதவுகிறது.

இந்த எண்ணிம உலகத்தை முதன்முதலில் அறிமுகப்படுத்திய பள்ளி அறை எது?$ta$,
    null,
    null,
    $ta$பாடுபவர்கள், ஆடுபவர்கள், நடிப்பவர்கள், பேசுபவர்கள் எனப் பலருக்கும் பொதுவான இடம் ஒன்று உண்டு.

அவர்கள் முன்னால் பார்வையாளர்கள்; அவர்களுக்காக ஒரு மேடை!

நம் பள்ளி விழாக்களும் கொண்டாட்டங்களும் உயிர்பெற்ற இடம் எது?$ta$
  ];
  v_next_clues text[] := array[
    $ta$கால்கள் இல்லாமல் பயணிக்க உதவுவான்.
சிறகுகள் இல்லாமல் வேகமாகச் செல்வான்.

ஓய்வெடுக்கும் நேரத்தில் மட்டும்
பல நண்பர்களுடன் ஒன்றாக நிற்பான்.

அவன் காத்திருக்கும் இடம் எது?$ta$,
    $ta$கிரிக்கெட்டிலும் மட்டை உண்டு; இங்கும் மட்டை உண்டு.

ஆனால் இங்கே நடுவில் ஒரு வலை உண்டு.

இரு அணிகள், ஐந்து வீரர்கள்.
கையில் மட்டை; காற்றில் பயணிப்பது சிறிய பந்து!

நாம் தேடும் அந்த விளையாட்டு நடைபெறும் இடம் எது?$ta$,
    $ta$இரண்டு எண்களை மட்டுமே அடிப்படையாகக் கொண்டு இயங்குகிறது.

ஆனால் கணக்கிடவும், படம் வரையவும், விளையாடவும், உலகத்துடன் இணையவும் உதவுகிறது.

இந்த எண்ணிம உலகத்தை முதன்முதலில் அறிமுகப்படுத்திய பள்ளி அறை எது?$ta$,
    $ta$மூன்று நிறங்கள், ஒரே நாடு!

சுதந்திர தினத்தன்று அனைவரின் பார்வையும் மேல்நோக்கிச் செல்லும்.

நம் பள்ளியில் தேசியக் கொடி பெருமையுடன் பறக்கும் இடம் எது?$ta$,
    $ta$மேகங்கள் தருகின்றன; ஆறுகள் எடுத்துச் செல்கின்றன.

மனிதர்கள் முதல் உயிரினங்கள் வரை அனைவருக்கும் இது அவசியம்.

நம் பள்ளியில் இதை உயரத்தில் சேமித்து வைக்கும் அமைப்பு எது?$ta$,
    $ta$பாடுபவர்கள், ஆடுபவர்கள், நடிப்பவர்கள், பேசுபவர்கள் எனப் பலருக்கும் பொதுவான இடம் ஒன்று உண்டு.

அவர்கள் முன்னால் பார்வையாளர்கள்; அவர்களுக்காக ஒரு மேடை!

நம் பள்ளி விழாக்களும் கொண்டாட்டங்களும் உயிர்பெற்ற இடம் எது?$ta$,
    $ta$அமைதியாக இருக்கும் ஓர் இடம்.
ஆனால் ஆயிரம் கதைகள் பேசும்.

பக்கங்கள் பல உண்டு;
புதிய உலகங்கள் பல உண்டு.

புத்தகங்கள் காத்திருக்கும் அந்த இடம் எது?$ta$
  ];
  v_final_intro text := $ta$ஏழு இடங்களையும் கடந்து வந்துவிட்டீர்கள்.
ஏழு எழுத்துகளையும் சேகரித்துவிட்டீர்கள்.

இப்போது உங்கள் தேடலின் அடுத்த அத்தியாயம்
உங்களுக்காகக் காத்திருக்கிறது.

இறுதிச் சவால் உங்களுக்காக ROOTS-ல் காத்திருக்கிறது!$ta$;
  v_codes text[] := array[]::text[];
  v_stage int;
  v_code text;
  v_bytes bytea;
  v_number bigint;
begin
  -- All seven stages use the supplied route clues. Five assigned starting
  -- points have opening riddles: Library, Cycle Stand, Ball Badminton,
  -- Computer Lab and Auditorium.
  for v_stage in 1..7 loop
    select code into v_code from public.game_stages where stage = v_stage;
    if v_code is not null then v_codes := array_append(v_codes, v_code); end if;
  end loop;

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

    insert into public.game_stages as existing
      (stage, location, letter, code, clue_ta, opening_clue_ta)
    values
      (v_stage, v_locations[v_stage], v_letters[v_stage], v_code,
       v_next_clues[v_stage], v_opening_clues[v_stage])
    on conflict (stage) do update set
      location = excluded.location,
      letter = excluded.letter,
      code = coalesce(existing.code, excluded.code),
      clue_ta = excluded.clue_ta,
      opening_clue_ta = excluded.opening_clue_ta;
  end loop;

  insert into public.game_final_settings(singleton, intro_ta)
  values (true, v_final_intro)
  on conflict (singleton) do update set intro_ta = excluded.intro_ta;
  -- Ensure every possible starting station has an opening clue.
  -- Stage 5 (Flag Post) is reached by the previous stage's tricolour clue;
  -- Stage 6 (Water Tank) is reached by the previous stage's water clue.
  update public.game_stages as target
  set opening_clue_ta = source.clue_ta
  from public.game_stages as source
  where (target.stage = 5 and source.stage = 4)
     or (target.stage = 6 and source.stage = 5);

end
$seed$;
