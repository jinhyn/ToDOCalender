from datetime import timedelta
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APITestCase

from .models import Category, Task
from .travel import calculate_travel_plans, calculate_travel_warnings


class UserDataIsolationTests(APITestCase):
    def setUp(self):
        User = get_user_model()
        self.user_a = User.objects.create_user(username="user-a")
        self.user_b = User.objects.create_user(username="user-b")
        self.category_a = Category.objects.create(user=self.user_a, name="A", color="#FF0000")
        self.category_b = Category.objects.create(user=self.user_b, name="B", color="#00FF00")
        self.task_a = Task.objects.create(
            user=self.user_a,
            title="A task",
            date=timezone.now(),
            category=self.category_a,
        )
        self.task_b = Task.objects.create(
            user=self.user_b,
            title="B task",
            date=timezone.now(),
            category=self.category_b,
        )

    def test_tasks_are_isolated_by_user(self):
        self.client.force_authenticate(self.user_a)
        response = self.client.get(reverse("task-list"))
        self.assertEqual(response.status_code, 200)
        self.assertEqual([item["id"] for item in response.data], [self.task_a.id])

    def test_categories_are_isolated_by_user(self):
        self.client.force_authenticate(self.user_a)
        response = self.client.get(reverse("category-list"))
        self.assertEqual(response.status_code, 200)
        self.assertEqual([item["id"] for item in response.data], [self.category_a.id])

    def test_cannot_update_or_delete_another_users_task(self):
        self.client.force_authenticate(self.user_a)
        update = self.client.patch(
            reverse("task-detail", args=[self.task_b.id]),
            {"title": "hijacked"},
            format="json",
        )
        self.assertEqual(update.status_code, 404)
        delete = self.client.delete(reverse("task-detail", args=[self.task_b.id]))
        self.assertEqual(delete.status_code, 404)
        self.assertTrue(Task.objects.filter(pk=self.task_b.id).exists())

    def test_cannot_update_or_delete_another_users_category(self):
        self.client.force_authenticate(self.user_a)
        update = self.client.patch(
            reverse("category-detail", args=[self.category_b.id]),
            {"name": "hijacked"},
            format="json",
        )
        self.assertEqual(update.status_code, 404)
        delete = self.client.delete(reverse("category-detail", args=[self.category_b.id]))
        self.assertEqual(delete.status_code, 404)
        self.assertTrue(Category.objects.filter(pk=self.category_b.id).exists())

    def test_cannot_assign_another_users_category(self):
        self.client.force_authenticate(self.user_a)
        response = self.client.post(reverse("task-list"), {
            "title": "invalid",
            "date": timezone.now().isoformat(),
            "category": self.category_b.id,
        }, format="json")
        self.assertEqual(response.status_code, 400)

    def test_task_end_must_not_precede_start(self):
        self.client.force_authenticate(self.user_a)
        start = timezone.now()
        response = self.client.post(reverse("task-list"), {
            "title": "invalid dates",
            "date": start.isoformat(),
            "end": (start - timedelta(minutes=1)).isoformat(),
        }, format="json")
        self.assertEqual(response.status_code, 400)

    def test_category_reorder_rejects_another_users_category(self):
        self.client.force_authenticate(self.user_a)
        response = self.client.patch(
            reverse("category-reorder"),
            {"orders": [{"id": self.category_a.id}, {"id": self.category_b.id}]},
            format="json",
        )
        self.assertEqual(response.status_code, 400)

    def test_category_reorder_requires_all_owned_categories(self):
        second = Category.objects.create(user=self.user_a, name="A2", color="#0000FF", order=1)
        self.client.force_authenticate(self.user_a)
        response = self.client.patch(
            reverse("category-reorder"),
            {"orders": [{"id": second.id}, {"id": self.category_a.id}]},
            format="json",
        )
        self.assertEqual(response.status_code, 200)
        self.category_a.refresh_from_db()
        second.refresh_from_db()
        self.assertEqual(second.order, 0)
        self.assertEqual(self.category_a.order, 1)

    def test_category_delete_preserves_tasks_and_unlinks_category(self):
        self.client.force_authenticate(self.user_a)
        response = self.client.delete(reverse("category-detail", args=[self.category_a.id]))
        self.assertEqual(response.status_code, 204)
        self.assertTrue(Task.objects.filter(pk=self.task_a.id).exists())
        self.task_a.refresh_from_db()
        self.assertIsNone(self.task_a.category_id)


class TravelWarningTests(APITestCase):
    def setUp(self):
        User = get_user_model()
        self.user = User.objects.create_user(username="travel-user")
        self.client.force_authenticate(self.user)
        self.base = timezone.now().replace(second=0, microsecond=0)

    def _task(self, title, start_minutes, end_minutes, location, location_name):
        return Task.objects.create(
            user=self.user,
            title=title,
            date=self.base + timedelta(minutes=start_minutes),
            end=self.base + timedelta(minutes=end_minutes),
            location=location,
            location_name=location_name,
        )

    @patch("todo.views.calculate_travel_plans")
    def test_travel_warnings_endpoint_returns_calculated_warnings(self, calculate):
        self._task("첫 일정", 0, 60, '{"lat":37.5,"lng":126.9}', "출발지")
        self._task("다음 일정", 70, 120, '{"lat":37.6,"lng":127.0}', "목적지")
        calculate.return_value = [{
            "previous_task_id": 1,
            "next_task_id": 2,
            "available_seconds": 600,
            "travel_seconds": 1200,
            "deficit_seconds": 600,
            "recommended_departure_at": self.base.isoformat(),
            "requires_attention": True,
            "reason": "travel_time",
        }]

        response = self.client.get(reverse("task-travel-warnings"))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.data["plans"]), 1)
        self.assertEqual(len(response.data["warnings"]), 1)
        calculate.assert_called_once()

    @patch("todo.views.calculate_travel_plans", return_value=[])
    def test_travel_warnings_isolated_to_authenticated_user(self, calculate):
        self._task("내 일정 1", 0, 30, '{"lat":37.5,"lng":126.9}', "내 위치 1")
        self._task("내 일정 2", 60, 90, '{"lat":37.6,"lng":127.0}', "내 위치 2")
        other = get_user_model().objects.create_user(username="other-travel-user")
        Task.objects.create(
            user=other,
            title="Other task",
            date=self.base,
            end=self.base + timedelta(minutes=30),
            location='{"lat":37.5,"lng":126.9}',
        )

        response = self.client.get(reverse("task-travel-warnings"))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["plans"], [])
        self.assertEqual(response.data["warnings"], [])
        calculate.assert_called_once()
        tasks = calculate.call_args.args[0]
        self.assertEqual(len(tasks), 2)
        self.assertTrue(all(task.user_id == self.user.id for task in tasks))
        self.assertEqual({task.title for task in tasks}, {"내 일정 1", "내 일정 2"})

    @patch("todo.travel._request_travel_time")
    def test_calculates_warning_when_fastest_travel_time_exceeds_gap(self, request):
        previous = self._task("이전 일정", 0, 60, '{"lat":37.5,"lng":126.9}', "출발지")
        next_task = self._task("다음 일정", 80, 120, '{"lat":37.6,"lng":127.0}', "목적지")
        request.return_value = {"duration": 30 * 60, "distance": 10000}

        warnings = calculate_travel_warnings([previous, next_task])

        self.assertEqual(len(warnings), 1)
        self.assertEqual(warnings[0]["next_task_id"], next_task.id)
        self.assertEqual(warnings[0]["available_seconds"], 20 * 60)
        self.assertEqual(warnings[0]["deficit_seconds"], 10 * 60)
        request.assert_called_once_with(
            {"lat": 37.5, "lng": 126.9},
            {"lat": 37.6, "lng": 127.0},
            previous.end,
        )

    @patch("todo.travel._request_travel_time")
    def test_does_not_call_routing_for_same_location(self, request):
        previous = self._task("이전 일정", 0, 60, '{"lat":37.5,"lng":126.9}', "같은 장소")
        next_task = self._task("다음 일정", 70, 120, '{"lat":37.5,"lng":126.9}', "같은 장소")

        warnings = calculate_travel_warnings([previous, next_task])

        self.assertEqual(warnings, [])
        request.assert_not_called()

    def test_travel_route_cache_reuses_result_within_same_10min_bucket(self):
        import json
        from urllib.error import URLError
        from django.core.cache import cache
        from django.test import override_settings
        from .travel import _request_travel_time

        cache.clear()
        origin = {"lat": 37.501234, "lng": 127.001234}
        destination = {"lat": 37.511234, "lng": 127.021234}
        departure = timezone.now().replace(minute=12, second=0, microsecond=0) + timedelta(hours=2)
        same_bucket_departure = departure.replace(minute=18)

        class FakeResponse:
            def __enter__(self):
                return self

            def __exit__(self, *_args):
                return False

            def read(self):
                return json.dumps({"routes": [{"summary": {"duration": 900, "distance": 4200}}]}).encode("utf-8")

        with override_settings(KAKAO_REST_API_KEY="test-kakao-key"):
            with patch("todo.travel.urlopen", return_value=FakeResponse()) as mock_urlopen:
                first = _request_travel_time(origin, destination, departure)
                second = _request_travel_time(origin, destination, same_bucket_departure)

            self.assertEqual(first, {"duration": 900, "distance": 4200})
            self.assertEqual(second, {"duration": 900, "distance": 4200})
            mock_urlopen.assert_called_once()

            other_dest = {"lat": 37.555, "lng": 127.055}
            with patch("todo.travel.urlopen", side_effect=URLError("timeout")) as mock_error_urlopen:
                failed_first = _request_travel_time(origin, other_dest, departure)
                failed_second = _request_travel_time(origin, other_dest, departure)

            self.assertIsNone(failed_first)
            self.assertIsNone(failed_second)
            self.assertEqual(mock_error_urlopen.call_count, 2)

    @patch("todo.travel._request_travel_time", return_value=None)
    def test_travel_warnings_endpoint_reports_failed_segment_count(self, request):
        self._task("이전 일정", 30, 60, '{"lat":37.5,"lng":126.9}', "출발지")
        self._task("다음 일정", 90, 120, '{"lat":37.6,"lng":127.0}', "목적지")

        response = self.client.get(reverse("task-travel-warnings"))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["plans"], [])
        self.assertEqual(response.data["warnings"], [])
        self.assertEqual(response.data["failed_segment_count"], 1)
        request.assert_called_once()

    @patch("todo.travel._request_travel_time", return_value={"duration": 3600, "distance": 10000})
    def test_includes_earlier_today_tasks_and_excludes_yesterday_and_beyond_14_days(self, request):
        now = timezone.now()
        start_of_today = timezone.localtime(now).replace(hour=0, minute=0, second=0, microsecond=0)
        yesterday_prev = start_of_today - timedelta(hours=4)
        yesterday_next = start_of_today - timedelta(hours=2)
        today_prev = start_of_today + timedelta(minutes=1)
        today_next = start_of_today + timedelta(minutes=2)
        future_prev = now + timedelta(days=15)
        future_next = now + timedelta(days=15, minutes=30)

        yesterday_tasks = [
            Task.objects.create(
                user=self.user, title="어제1", date=yesterday_prev, end=yesterday_prev + timedelta(minutes=30),
                location='{"lat":37.5,"lng":126.9}', location_name="어제출발",
            ),
            Task.objects.create(
                user=self.user, title="어제2", date=yesterday_next, end=yesterday_next + timedelta(minutes=30),
                location='{"lat":37.6,"lng":127.0}', location_name="어제도착",
            ),
        ]
        today_task_1 = Task.objects.create(
            user=self.user, title="오늘1", date=today_prev, end=today_prev + timedelta(minutes=1),
            location='{"lat":37.5,"lng":126.9}', location_name="오늘출발",
        )
        today_task_2 = Task.objects.create(
            user=self.user, title="오늘2", date=today_next, end=today_next + timedelta(minutes=30),
            location='{"lat":37.6,"lng":127.0}', location_name="오늘도착",
        )
        future_tasks = [
            Task.objects.create(
                user=self.user, title="먼미래1", date=future_prev, end=future_prev + timedelta(minutes=15),
                location='{"lat":37.5,"lng":126.9}', location_name="미래출발",
            ),
            Task.objects.create(
                user=self.user, title="먼미래2", date=future_next, end=future_next + timedelta(minutes=30),
                location='{"lat":37.6,"lng":127.0}', location_name="미래도착",
            ),
        ]

        self.assertEqual(calculate_travel_plans(yesterday_tasks), [])
        self.assertEqual(calculate_travel_plans(future_tasks), [])

        plans = calculate_travel_plans([today_task_1, today_task_2])

        self.assertEqual(plans.failed_segment_count, 0)
        self.assertEqual(len(plans), 1)
        self.assertEqual(plans[0]["next_task_id"], today_task_2.id)
        self.assertTrue(plans[0]["requires_attention"])
        request.assert_called_once()


class KakaoTokenAuthenticationCacheTests(APITestCase):
    def test_caches_kakao_user_lookup_for_repeated_bearer_token(self):
        from django.core.cache import cache
        from .authentication import KakaoTokenAuthentication

        cache.clear()
        with patch.object(
            KakaoTokenAuthentication,
            "_get_kakao_user",
            return_value={"id": 999001, "kakao_account": {"profile": {"nickname": "Tester"}}},
        ) as mock_lookup:
            headers = {"HTTP_AUTHORIZATION": "Bearer test-cache-token-123"}
            first = self.client.get(reverse("task-list"), **headers)
            second = self.client.get(reverse("task-list"), **headers)

        self.assertEqual(first.status_code, 200)
        self.assertEqual(second.status_code, 200)
        mock_lookup.assert_called_once_with("test-cache-token-123")
