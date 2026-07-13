"use server";

import { createClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

export async function createFamily(formData: FormData) {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims) redirect("/auth/login");

  const userId = claims.claims.sub;

  // Ensure a profile row exists
  await supabase
    .from("profiles")
    .upsert({ id: userId }, { onConflict: "id", ignoreDuplicates: true });

  const name = formData.get("name") as string;
  const is_public = formData.get("is_public") === "on";

  const { data: family, error } = await supabase
    .from("families")
    .insert({ name, is_public, created_by: userId })
    .select("id")
    .single();

  if (error || !family) throw new Error(error?.message ?? "Failed to create family");

  await supabase.from("family_members").insert({
    family_id: family.id,
    user_id: userId,
    role: "admin",
    status: "active",
  });

  redirect(`/families/${family.id}`);
}

export async function searchUsers(
  query: string,
  familyId: string
): Promise<Array<{ id: string; name: string | null }>> {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims) return [];

  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  // Get existing member user IDs to exclude
  const { data: members } = await supabase
    .from("family_members")
    .select("user_id")
    .eq("family_id", familyId);
  const excludeIds = members?.map((m) => m.user_id) ?? [];

  // Search profiles by name
  let profileQuery = supabase
    .from("profiles")
    .select("id, name")
    .ilike("name", `%${trimmed}%`)
    .limit(8);

  if (excludeIds.length > 0) {
    profileQuery = profileQuery.not("id", "in", `(${excludeIds.join(",")})`);
  }

  const { data: profiles } = await profileQuery;

  return profiles ?? [];
}

export async function inviteToFamily(familyId: string, userId: string) {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims) redirect("/auth/login");

  // Check if already a member
  const { data: existing } = await supabase
    .from("family_members")
    .select("id, status")
    .eq("family_id", familyId)
    .eq("user_id", userId)
    .single();

  if (existing) {
    if (existing.status === "active") throw new Error("That user is already a member of this family");
    if (existing.status === "invited") throw new Error("That user has already been invited");
  }

  const { error } = await supabase.from("family_members").insert({
    family_id: familyId,
    user_id: userId,
    role: "member",
    status: "invited",
  });

  if (error) throw new Error(error.message);
  revalidatePath(`/families/${familyId}`);
}

export async function acceptInvitation(memberId: string) {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims) redirect("/auth/login");

  const userId = claims.claims.sub;

  // Fetch family_id before updating so we can revalidate the specific family page
  const { data: member } = await supabase
    .from("family_members")
    .select("family_id")
    .eq("id", memberId)
    .eq("user_id", userId)
    .single();

  const { error } = await supabase
    .from("family_members")
    .update({ status: "active" })
    .eq("id", memberId)
    .eq("user_id", userId);

  if (error) throw new Error(error.message);

  revalidatePath("/families");
  revalidatePath("/feed");
  if (member?.family_id) revalidatePath(`/families/${member.family_id}`);
}

export async function declineInvitation(memberId: string) {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims) redirect("/auth/login");

  const userId = claims.claims.sub;

  // Fetch family_id before deleting so we can revalidate the specific family page
  const { data: member } = await supabase
    .from("family_members")
    .select("family_id")
    .eq("id", memberId)
    .eq("user_id", userId)
    .single();

  const { error } = await supabase
    .from("family_members")
    .delete()
    .eq("id", memberId)
    .eq("user_id", userId);

  if (error) throw new Error(error.message);

  revalidatePath("/families");
  revalidatePath("/feed");
  if (member?.family_id) revalidatePath(`/families/${member.family_id}`);
}

async function isActiveFamilyMember(
  supabase: Awaited<ReturnType<typeof createClient>>,
  familyId: string,
  userId: string
): Promise<boolean> {
  const { data } = await supabase
    .from("family_members")
    .select("id")
    .eq("family_id", familyId)
    .eq("user_id", userId)
    .eq("status", "active")
    .maybeSingle();
  return !!data;
}

export async function addCookbookToFamily(familyId: string, cookbookId: string) {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims) redirect("/auth/login");
  const userId = claims.claims.sub;

  if (!(await isActiveFamilyMember(supabase, familyId, userId))) {
    throw new Error("You must be a member of this family to add cookbooks to it");
  }

  const { data: cookbook } = await supabase
    .from("cookbooks")
    .select("is_public, created_by")
    .eq("id", cookbookId)
    .single();

  if (!cookbook || (!cookbook.is_public && cookbook.created_by !== userId)) {
    throw new Error("You can only add public cookbooks, or cookbooks you created, to a family");
  }

  const { error } = await supabase
    .from("family_cookbooks")
    .insert({ family_id: familyId, cookbook_id: cookbookId, added_by: userId });

  if (error) throw new Error(error.message);

  revalidatePath(`/families/${familyId}`);
}

export async function removeCookbookFromFamily(familyId: string, cookbookId: string) {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims) redirect("/auth/login");
  const userId = claims.claims.sub;

  if (!(await isActiveFamilyMember(supabase, familyId, userId))) {
    throw new Error("You must be a member of this family to remove cookbooks from it");
  }

  const { error } = await supabase
    .from("family_cookbooks")
    .delete()
    .eq("family_id", familyId)
    .eq("cookbook_id", cookbookId);

  if (error) throw new Error(error.message);

  revalidatePath(`/families/${familyId}`);
}

export async function addRecipeToFamily(familyId: string, recipeId: string) {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims) redirect("/auth/login");
  const userId = claims.claims.sub;

  if (!(await isActiveFamilyMember(supabase, familyId, userId))) {
    throw new Error("You must be a member of this family to add recipes to it");
  }

  const { data: recipe } = await supabase
    .from("recipes")
    .select("is_public, created_by")
    .eq("id", recipeId)
    .single();

  if (!recipe || (!recipe.is_public && recipe.created_by !== userId)) {
    throw new Error("You can only add public recipes, or recipes you created, to a family");
  }

  const { error } = await supabase
    .from("family_recipes")
    .insert({ family_id: familyId, recipe_id: recipeId });

  if (error) throw new Error(error.message);

  revalidatePath(`/families/${familyId}`);
}

export async function removeRecipeFromFamily(familyId: string, recipeId: string) {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims) redirect("/auth/login");
  const userId = claims.claims.sub;

  if (!(await isActiveFamilyMember(supabase, familyId, userId))) {
    throw new Error("You must be a member of this family to remove recipes from it");
  }

  const { error } = await supabase
    .from("family_recipes")
    .delete()
    .eq("family_id", familyId)
    .eq("recipe_id", recipeId);

  if (error) throw new Error(error.message);

  revalidatePath(`/families/${familyId}`);
}
