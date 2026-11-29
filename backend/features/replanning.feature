Feature: Update the plan as I make progress (US-2) and stay in control (US-3)
  As a student, I want to mark sessions as complete, delayed or missed
  so that the rest of my schedule adjusts automatically,
  without the planner overriding the changes I made myself.

  Background:
    Given today is Monday "2026-11-09" at "09:00"
    And I am free Monday to Thursday from 6 PM to 10 PM
    And I have a task "Project slides" due Friday that needs 3 hours
    And I have a task "Reading" due Friday that needs 3 hours

  Scenario: Missed session gets moved
    Given my plan has "Project slides" on Tuesday at 7:30 PM
    And it is now Tuesday at 9 PM and I did my other sessions so far
    When I mark that session as missed
    Then the planner suggests a later free slot before the deadline
    And sessions for other tasks do not change

  Scenario: Moving a suggested session survives later re-plans
    Given the planner put "Reading" on Wednesday at 9 PM
    When I move it to Thursday at 6 PM
    Then the plan saves my change
    And later re-plans leave that session where I put it
