import React from "react";
import { View, TouchableOpacity, ScrollView } from "react-native";
import Text from "../../components/Text";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation, NavigationProp, ParamListBase } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";

// ─── Shared helper components ───────────────────────────────────────────────

function SectionHeading({ text }: { text: string }) {
  return (
    <Text style={{ fontSize: 15, fontWeight: "700", color: "#194132", marginTop: 20, marginBottom: 6 }}>
      {text}
    </Text>
  );
}

function Body({ text }: { text: string }) {
  return (
    <Text style={{ fontSize: 14, color: "#374151", lineHeight: 22 }}>
      {text}
    </Text>
  );
}

function BulletList({ items }: { items: string[] }) {
  return (
    <View style={{ marginTop: 4 }}>
      {items.map((item, i) => (
        <View key={i} style={{ flexDirection: "row", marginBottom: 4 }}>
          <Text style={{ fontSize: 14, color: "#374151", marginRight: 6 }}>•</Text>
          <Text style={{ fontSize: 14, color: "#374151", lineHeight: 22, flex: 1 }}>{item}</Text>
        </View>
      ))}
    </View>
  );
}

function ScreenHeader({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <View
      className="flex-row items-center px-4 bg-gray-50"
      style={{ paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: "#e5e7eb" }}
    >
      <TouchableOpacity onPress={onBack} className="mr-3">
        <Ionicons name="arrow-back" size={26} color="#111827" />
      </TouchableOpacity>
      <Text style={{ fontSize: 20, fontWeight: "700", color: "#111827" }}>{title}</Text>
    </View>
  );
}

function EffectiveDateBadge() {
  return (
    <View style={{ alignSelf: "flex-start", backgroundColor: "#e6f0ec", borderRadius: 999, paddingHorizontal: 12, paddingVertical: 4, marginBottom: 16 }}>
      <Text style={{ fontSize: 12, color: "#194132", fontWeight: "600" }}>Effective: 2025–2027</Text>
    </View>
  );
}

// ─── Screen 1: TermsAndPrivacyScreen (default export) ───────────────────────

export default function TermsAndPrivacyScreen() {
  const navigation = useNavigation<NavigationProp<ParamListBase>>();

  return (
    <SafeAreaView className="flex-1 bg-gray-50">
      <ScreenHeader title="Terms and Privacy" onBack={() => navigation.goBack()} />

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 96, paddingTop: 16 }}
      >
        <View className="px-4">
          <Text className="text-base font-semibold text-gray-500 uppercase mb-3">
            Legal
          </Text>
          <View className="bg-white rounded-xl overflow-hidden mb-6">
            <TouchableOpacity
              className="p-4 flex-row items-center justify-between border-b border-gray-100"
              onPress={() => navigation.navigate("TermsOfServiceScreen" as never)}
            >
              <View className="flex-row items-center flex-1">
                <Ionicons name="document-text-outline" size={24} color="#6b7280" />
                <Text className="text-base text-gray-800 ml-4">Terms of Service</Text>
              </View>
              <Ionicons name="chevron-forward" size={24} color="#d1d5db" />
            </TouchableOpacity>
            <TouchableOpacity
              className="p-4 flex-row items-center justify-between"
              onPress={() => navigation.navigate("PrivacyPolicyScreen" as never)}
            >
              <View className="flex-row items-center flex-1">
                <Ionicons name="shield-checkmark-outline" size={24} color="#6b7280" />
                <Text className="text-base text-gray-800 ml-4">Privacy Policy</Text>
              </View>
              <Ionicons name="chevron-forward" size={24} color="#d1d5db" />
            </TouchableOpacity>
          </View>
        </View>
      </ScrollView>

      {/* Fixed bottom info text */}
      <View
        style={{
          position: "absolute",
          bottom: 0,
          left: 0,
          right: 0,
          paddingBottom: 24,
          paddingHorizontal: 20,
          paddingTop: 12,
          backgroundColor: "#f9fafb",
        }}
      >
        <Text style={{ fontSize: 12, color: "#9ca3af", textAlign: "center", lineHeight: 18 }}>
          By using HAIN, you agree to our Terms of Service and Privacy Policy.
        </Text>
        <Text style={{ fontSize: 12, color: "#9ca3af", textAlign: "center", lineHeight: 18 }}>
          hainadmin@gmail.com
        </Text>
      </View>
    </SafeAreaView>
  );
}

// ─── Screen 2: TermsOfServiceScreen (named export) ──────────────────────────

export function TermsOfServiceScreen() {
  const navigation = useNavigation<NavigationProp<ParamListBase>>();

  return (
    <SafeAreaView className="flex-1 bg-gray-50">
      <ScreenHeader title="Terms of Service" onBack={() => navigation.goBack()} />

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 60, paddingTop: 16 }}
      >
        <View className="px-4">
          <EffectiveDateBadge />

          <View style={{ backgroundColor: "white", borderRadius: 16, padding: 16 }}>

            <SectionHeading text="1. ACCEPTING THESE TERMS" />
            <Body text="By downloading, installing, accessing, or using HAIN, you have read and agreed to these Terms and Conditions. If you do not agree to these terms, please do not use the app. These terms constitute a legally binding agreement between you (the user) and the HAIN development team (the developers)." />
            <Body text={"\nHAIN is a smart mobile application developed as part of an academic thesis at STI College Novaliches under the Bachelor of Science in Computer Science program. While the application is intended for real-world use and follows legal and ethical standards, users are advised that the system is developed in an academic context."} />

            <SectionHeading text="2. CREATING AN ACCOUNT" />

            <SectionHeading text="2.1 Age Requirement" />
            <Body text="You must be at least 18 years old to create an account. This follows Republic Act No. 10173 (Data Privacy Act of 2012), which protects personal information and requires that users give informed consent. The app will check your birthdate during sign-up and will not allow anyone under 18 to register." />

            <SectionHeading text="2.2 Account Creation" />
            <Body text="To create an account, you can register using your email address and a password, or sign in through your Google or Facebook account. If you use Google or Facebook to sign in for the first time, HAIN will automatically create a new account for you or connect it to an existing one." />
            <Body text={"\nAccepted email providers: Gmail, Yahoo Mail, Outlook/Hotmail/Live, iCloud/Me/Mac, ProtonMail, AOL Mail, GMX Mail."} />

            <SectionHeading text="2.3 Password Rules" />
            <Body text="Your password must follow these rules:" />
            <BulletList items={[
              "At least 8 characters long, but no more than 64 characters",
              "Must include at least one uppercase letter",
              "Must include at least one lowercase letter",
              "Must include at least one number",
              "Must include at least one special character (e.g. !, @, #, $)",
              "Must not contain spaces",
            ]} />
            <Body text="These same rules apply when you change or reset your password." />

            <SectionHeading text="2.4 Keeping Your Account Safe" />
            <Body text="You are responsible for keeping your login details private. Do not share your password with anyone. If you think someone else has accessed your account, contact us right away. Everything that happens in your account is your responsibility." />

            <SectionHeading text={'2.5 Staying Signed In (Remember Me)'} />
            <Body text={'When you log in, you can choose to stay signed in by turning on the "Remember Me" option. This keeps you logged in even after you close the app.'} />

            <SectionHeading text="3. MANAGING YOUR ACCOUNT" />

            <SectionHeading text="3.1 Updating Your Profile" />
            <Body text="Once you are logged in, you can update your profile at any time. You can change your display name, bio, profile photo, food preferences, dietary restrictions, allergens, and interests." />

            <SectionHeading text="3.2 Changing Your Password" />
            <Body text="You can change your password anytime through the app settings. The new password must follow the same password rules listed in Section 2.3." />

            <SectionHeading text={'3.3 Forgot Your Password'} />
            <Body text={'If you forget your password, you can request a password reset through the "Forgot Password" option on the login screen. The app will send a reset code to your email. This code is only valid for a limited time.'} />

            <SectionHeading text="3.4 Logging Out" />
            <Body text="You can log out of HAIN at any time through the app settings. When you log out, your session ends and your login token is removed from the app." />

            <SectionHeading text="3.5 Deleting Your Account" />
            <Body text="If you want to delete your account, you can request it through the app settings:" />
            <BulletList items={[
              "Your account will be marked for deletion but not deleted right away.",
              "You have 30 days to change your mind and cancel the deletion request.",
              "After 30 days, your account and all your personal data will be permanently removed.",
            ]} />
            <Body text="This process follows Republic Act No. 10173 (Data Privacy Act of 2012)." />

            <SectionHeading text="4. USING THE APP" />

            <SectionHeading text="4.1 What You Can Do" />
            <Body text="HAIN is made to help you plan meals, find and share recipes, manage your pantry, and get AI-powered meal suggestions. You agree to use the app responsibly and in accordance with Philippine laws." />

            <SectionHeading text="4.2 Posting Recipes and Comments" />
            <Body text="All posts go through an admin review before appearing publicly. When you post content:" />
            <BulletList items={[
              "You confirm the content is yours or you have permission to share it.",
              "You give HAIN permission to show your content inside the app.",
              "You still own your content. HAIN does not claim ownership over it.",
              "You agree not to post anything fake, harmful, offensive, or stolen.",
            ]} />

            <SectionHeading text="4.3 Free and Premium Features" />
            <Body text="HAIN has three subscription tiers: Freemium (Free), Basic (₱99/month or ₱950/year), and Pro (₱149/month or ₱1,440/year). Allergen and dietary filters are unlimited across all tiers because your safety always comes first." />

            <SectionHeading text="4.4 Things You Must Not Do" />
            <BulletList items={[
              "Bully, harass, or disrespect other users.",
              "Post spam or unauthorized advertisements.",
              "Share fake health advice or misleading food information.",
              "Try to hack, break, or manipulate the app or its servers.",
              "Use bots or automated tools to scrape data from the app.",
              "Create multiple accounts to get around limits or rules.",
            ]} />

            <SectionHeading text="5. AI-POWERED FEATURES" />

            <SectionHeading text="5.1 How the AI Works" />
            <Body text="HAIN uses the Mistral 7B Instruct model through the Hugging Face Inference API to suggest meals based on your pantry, food preferences, and allergen profile using Retrieval Augmented Generation (RAG)." />

            <SectionHeading text="5.2 Health Disclaimer" />
            <Body text="Meal suggestions are not medical or nutritional advice. If you have any health conditions, allergies, or dietary restrictions, please seek advice from a healthcare professional or registered dietitian. If you do not fill in your allergen profile, you may receive suggestions that include ingredients you are allergic to." />

            <SectionHeading text="5.3 AI Cooking Assistant" />
            <Body text="The AI Cooking Assistant answers your cooking questions and can suggest ingredient substitutions. Its answers are AI-generated and may not always be 100% accurate." />

            <SectionHeading text="5.4 Community Recipes" />
            <Body text="Recipes posted by other HAIN users have not been verified by the app team or any nutritionist. Try community recipes at your own discretion." />

            <SectionHeading text="6. CONTENT MODERATION" />
            <Body text="HAIN has an admin dashboard where the team reviews reported content. Admins can approve, reject, or remove posts that break these terms. If you see something inappropriate, please use the report button." />

            <SectionHeading text="7. CULTURAL RESPECT" />
            <Body text="HAIN features Filipino regional cuisines and international cuisines. Please be respectful when commenting on recipes from other cultures and regions." />

            <SectionHeading text="8. INTELLECTUAL PROPERTY" />
            <Body text="The app design, code, logo, and features of HAIN belong to the HAIN development team. You are not allowed to copy, reproduce, or reverse-engineer any part of the app without permission." />

            <SectionHeading text="9. WHAT WE ARE NOT RESPONSIBLE FOR" />
            <BulletList items={[
              "Health problems or allergic reactions from following AI meal suggestions or community recipes.",
              "Loss of data caused by technical errors or system outages.",
              "Any damage or loss caused by how you use the app.",
              "The accuracy of AI-generated content.",
            ]} />

            <SectionHeading text="10. CHANGES TO THESE TERMS" />
            <Body text="We may update these Terms and Conditions from time to time. If we make important changes, we will notify you through the app or by email." />

            <SectionHeading text="11. GOVERNING LAW" />
            <Body text="These Terms and Conditions follow the laws of the Republic of the Philippines, including:" />
            <BulletList items={[
              "Republic Act No. 10173 – Data Privacy Act of 2012",
              "Republic Act No. 8792 – Electronic Commerce Act of 2000",
              "Republic Act No. 10175 – Cybercrime Prevention Act of 2012",
            ]} />

            <SectionHeading text="12. CONTACT US" />
            <Body text="For questions, contact us at: hainprivacy@gmail.com" />

          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

// ─── Screen 3: PrivacyPolicyScreen (named export) ───────────────────────────

export function PrivacyPolicyScreen() {
  const navigation = useNavigation<NavigationProp<ParamListBase>>();

  return (
    <SafeAreaView className="flex-1 bg-gray-50">
      <ScreenHeader title="Privacy Policy" onBack={() => navigation.goBack()} />

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 60, paddingTop: 16 }}
      >
        <View className="px-4">
          <EffectiveDateBadge />

          <View style={{ backgroundColor: "white", borderRadius: 16, padding: 16 }}>

            <SectionHeading text="1. WHAT INFORMATION WE COLLECT" />

            <SectionHeading text="1.1 Account Information" />
            <Body text="When you sign up, we collect your full name, birthdate, dietary preferences, allergen profile, food interests, preferred cuisine types, display name, bio, and profile photo." />

            <SectionHeading text="1.2 Sign-In Method" />
            <Body text="If you register with email and password, we store your email and a hashed version of your password. We never store your password in plain text. If you sign in using Google or Facebook, we receive limited information to create or link your account." />

            <SectionHeading text="1.3 Content You Post" />
            <Body text="We collect recipes, photos, and cooking instructions you post, comments, likes, and saves on other users' posts, and reports you submit on inappropriate content." />

            <SectionHeading text="1.4 Pantry and Meal Planning Data" />
            <Body text="We collect ingredients you add to your pantry, meal plans you create, and grocery lists you generate." />

            <SectionHeading text="1.5 App Activity" />
            <Body text="We collect recipes you view, save, or like, AI suggestion requests, app features you use and how often, and reports and concerns." />

            <SectionHeading text="1.6 Device Information" />
            <Body text="With your permission, we may collect your device type, operating system, and general location (only if you allow it, used to improve regional recipe suggestions)." />

            <SectionHeading text="2. HOW WE USE YOUR INFORMATION" />
            <BulletList items={[
              "Give you personalized meal suggestions using your pantry, preferences, and allergen profile.",
              "Manage your account, verify your age, and handle sign-in.",
              "Show your public recipes and interactions on the HAIN newsfeed.",
              "Improve the app using usage data and error logs.",
              "Send notifications about pantry expiry dates, account activity, and app updates.",
              "Process your subscription payments through a trusted third-party provider.",
              "Follow Philippine law when required.",
            ]} />

            <SectionHeading text="3. HOW THE AI USES YOUR DATA" />
            <Body text="Your pantry contents, food preferences, and allergen profile are included in requests sent to the Hugging Face Inference API. The AI looks up real recipes from the HAIN database before generating suggestions. AI cooking assistant conversations are session-based and not saved permanently unless you save them yourself." />

            <SectionHeading text="4. WHO WE SHARE YOUR DATA WITH" />
            <Body text="We do not sell your personal data. We only share it with:" />
            <BulletList items={[
              "Other HAIN users: Your public recipes, comments, and profile are visible to other registered users.",
              "AI service provider: Some data is sent to the Hugging Face Inference API for meal suggestions only.",
              "Government authorities: If required by Philippine law or a valid court order.",
              "Emergency situations: If needed to prevent harm or stop illegal activity.",
            ]} />

            <SectionHeading text="5. HOW WE PROTECT YOUR DATA" />
            <BulletList items={[
              "AES-256 Encryption: Your personal data in our database is encrypted.",
              "HTTPS/TLS Encryption: All data between your phone and our servers is encrypted.",
              "Password Hashing: Your password is stored as a bcrypt hash. We never store your actual password.",
              "Secure Tokens: Your session is managed through a secure JWT. When you log out, your token is removed.",
              "Password Reset Security: Reset tokens expire after a set time.",
              "Role-Based Access: Only authorized people can access the right data.",
              "Input Validation: All input is checked and cleaned before being saved.",
            ]} />

            <SectionHeading text="6. HOW LONG WE KEEP YOUR DATA" />
            <Body text="We keep your data as long as your account is active." />
            <BulletList items={[
              "A 30-day waiting period begins when you request deletion.",
              "You can cancel the deletion during those 30 days.",
              "After 30 days, your account and all personal data are permanently deleted.",
              "Some data may be kept longer if required by Philippine law.",
            ]} />

            <SectionHeading text="7. YOUR RIGHTS" />

            <SectionHeading text="7.1 Rights Under Philippine Law (RA 10173)" />
            <BulletList items={[
              "Right to be Informed: Know what data we collect and how we use it.",
              "Right to Access: See your personal data through your profile settings.",
              "Right to Correct: Update or fix your personal information anytime.",
              "Right to Delete: Request permanent deletion with a 30-day grace period.",
              "Right to Data Portability: Export your data in JSON format from app settings.",
              "Right to Object: Object to how we process your data in certain situations.",
              "Right to Complain: File a complaint with the National Privacy Commission at www.privacy.gov.ph.",
            ]} />

            <SectionHeading text="7.2 Additional Rights for EU Users (GDPR)" />
            <BulletList items={[
              "Request a full copy of all data we have about you.",
              "Ask us to delete your data completely (right to be forgotten).",
              "Ask us to stop or limit how we use your data.",
              "Move your data to another service.",
              "File a complaint with your local data protection authority.",
            ]} />

            <SectionHeading text="7.3 Additional Rights for California Users (CCPA)" />
            <BulletList items={[
              "Know what personal information we collect, use, and share.",
              "Ask us to delete your personal information.",
              "Opt out of the sale of your data. (Note: HAIN does not sell your data.)",
              "Not be treated differently for using these rights.",
            ]} />

            <SectionHeading text="8. AGE RESTRICTION" />
            <Body text="HAIN is only for users who are 18 years old or older. The app checks your birthdate when you sign up. If we find out a minor has created an account, we will delete it immediately. Contact hainprivacy@gmail.com if you believe a minor has registered." />

            <SectionHeading text="9. CHANGES TO THIS PRIVACY POLICY" />
            <Body text="We may update this Privacy Policy when needed. We will notify you of important changes through the app. Continued use of HAIN after an update means you agree to the new policy." />

            <SectionHeading text="10. CONTACT US" />
            <Body text="Email: hainprivacy@gmail.com" />
            <Body text={"\nFor data privacy complaints in the Philippines:\nNational Privacy Commission (NPC) – www.privacy.gov.ph | complaints@privacy.gov.ph"} />

          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
