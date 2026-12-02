-- 30 FAKE applications for testing CV screening (/admin/recruitment).
--
-- Run in the Supabase SQL editor. Every fake row is marked:
--   email  = fakeNN@example.test   and   answers->>'fake' = 'true'
-- They have no CV (cv_path is null).
--
-- To remove them again (also removes their assignments and reviews):
--   delete from public.applications where answers->>'fake' = 'true';
--
-- Running it twice adds another 30 (emails repeat; that's fine for tests).

insert into public.applications (
  round, status, first_name, last_name, email, university, degree,
  field_of_study, semester_of_study, main_skill_area, answers
)
select
  'Winter Semester 2026/27',
  'received',
  d.first_name,
  d.last_name,
  d.email,
  d.university,
  d.degree,
  d.field,
  d.semester,
  d.main_area,
  jsonb_build_object(
    'fake', true,
    'firstName', d.first_name,
    'lastName', d.last_name,
    'email', d.email,
    'phone', '+49 000 000000',
    'matriculationNumber', '00000000',
    'university', d.university,
    'universityOther', '',
    'degree', d.degree,
    'fieldOfStudy', d.field,
    'semester', d.semester,
    'living', 'munich',
    'livingOther', '',
    'heardAbout', 'Instagram',
    'attendance', jsonb_build_object('interview', 'yes', 'onboarding', 'yes'),
    'hoursPerWeek', (8 + d.i % 12)::text,
    'otherCommitments', 'Fake applicant - part-time job, 8 h/week.',
    'work', jsonb_build_object(
      'whyRobotum', 'Fake answer: I want to build real robots with a team.',
      'curiosity', 'Fake answer: I took apart an old printer to see how the stepper motors work.',
      'teamwork', 'Fake answer: in a group project nobody owned the deadline, so I set up a weekly check-in.',
      'commitment', 'Fake answer: a project I care about and people I like working with.',
      'experience', 'Fake answer: tutor, volunteer at a repair cafe.'
    ),
    'skillLevels', jsonb_build_object(
      'CAD', (array['none','some','a_lot'])[1 + d.i % 3],
      '3D printing', (array['some','none','a_lot'])[1 + d.i % 3],
      'Manufacturing / machining', (array['none','none','some'])[1 + d.i % 3],
      'PCB design', (array['none','some','none','a_lot'])[1 + d.i % 4],
      'Embedded C/C++', (array['some','none','a_lot','none'])[1 + d.i % 4],
      'Python', (array['a_lot','some','some','none'])[1 + d.i % 4],
      'C++', (array['none','some','a_lot'])[1 + (d.i + 1) % 3],
      'ROS', (array['none','none','some','a_lot'])[1 + d.i % 4],
      'Control systems', (array['none','some'])[1 + d.i % 2],
      'Computer vision', (array['none','some','none','a_lot','none'])[1 + d.i % 5],
      'Machine learning', (array['none','a_lot','some','none','none'])[1 + d.i % 5],
      'Web development', (array['none','some'])[1 + (d.i + 1) % 2],
      'Project management', (array['some','none'])[1 + d.i % 2],
      'Marketing & social media', 'none',
      'Graphic / UI design', (array['none','none','some'])[1 + d.i % 3],
      'Video & photography', 'none'
    ),
    'roles', to_jsonb(array[d.role1, d.role2]),
    'projectType', (array['advanced','entry','entry','non_technical'])[1 + d.i % 4],
    'curiousProjects', 'Fake answer: the humanoid and anything with drones.',
    'mainSkillArea', d.main_area,
    'mainSkillStory', d.main_story,
    'secondSkillArea', d.second_area,
    'secondSkillStory', case when d.second_area = '' then '' else
      'Fake answer: smaller project in ' || d.second_area || '. I did the basics and learned a lot from a teammate.' end,
    'links', case when d.i % 3 = 0 then 'https://github.com/example  https://example.com/portfolio' else '' end
  )
from (
  select
    i,
    (array['Lena','Jonas','Mia','Felix','Sara','Luca','Hannah','Elias','Nora','Paul',
           'Amira','Tim','Clara','Noah','Ida'])[1 + i % 15] as first_name,
    'Fake-' || lpad(i::text, 2, '0') as last_name,
    format('fake%s@example.test', lpad(i::text, 2, '0')) as email,
    (array['Technical University of Munich (TUM)','Technical University of Munich (TUM)',
           'Ludwig Maximilian University (LMU)','Munich University of Applied Sciences (HM)'])[1 + i % 4] as university,
    (array['Bachelor','Bachelor','Master','Exchange'])[1 + i % 4] as degree,
    (array['Mechanical Engineering','Electrical Engineering','Informatics','Robotics',
           'Physics','Management & Technology','Industrial Design'])[1 + i % 7] as field,
    (1 + i % 9)::text as semester,
    -- Mostly tech areas; a few Business / Other so the "unmatched" pool has entries.
    (array['Mechanical','Electronics','Software','AI/ML','SLAM','Design',
           'Mechanical','Software','Electronics','Business','AI/ML','Other'])[1 + i % 12] as main_area,
    (array['Electronics','','Mechanical','Software','AI/ML','','Software',
           'AI/ML','','','SLAM',''])[1 + i % 12] as second_area,
    (array['Mechanical engineering','Electronics','Robotics software','AI / ML',
           'Perception & SLAM','Design'])[1 + i % 6] as role1,
    (array['Embedded software','Project management','Mechanical engineering',
           'Robotics software','Electronics'])[1 + i % 5] as role2,
    (array[
      'Fake answer: designed and printed a gripper for a robot arm. The first version slipped, so I added a rubber pad and changed the finger angle.',
      'Fake answer: built a small motor driver board. It overheated until I redid the layout with a bigger ground plane.',
      'Fake answer: wrote a Python tool that parses sensor logs. It was slow until I switched to numpy.',
      'Fake answer: trained an image classifier for a course. It overfitted badly; data augmentation fixed most of it.',
      'Fake answer: ran ORB-SLAM on a phone video for a seminar. Fast turns lost tracking, so we lowered the speed.',
      'Fake answer: in a course project we built a line follower. I mostly watched the others and did the report.'
    ])[1 + i % 6] as main_story
  from generate_series(1, 30) as i
) d;
